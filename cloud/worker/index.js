// KUROVA V0.15 - Cloudflare Worker Backend
// Cloud API routes with multi-provider failover, specialist agents, vision, outreach, studio, and guardian

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = url.method;

    // CORS headers for all responses
    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Kurova-Pin',
      'Access-Control-Max-Age': '86400',
    };

    // Handle OPTIONS preflight
    if (method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    // Health endpoint - no auth
    if (path === '/api/v1/health' && method === 'GET') {
      return new Response(
        JSON.stringify({
          version: '0.15.0',
          status: 'online',
          providers: {
            gemini: !!env.GEMINI_API_KEY,
            nvidia: !!env.NVIDIA_API_KEY,
            openrouter: !!env.OPENROUTER_API_KEY,
          },
        }),
        {
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
          status: 200,
        }
      );
    }

    // Guardian auth middleware for all /api/v1/* except health
    const authPaths = path.startsWith('/api/v1/') && path !== '/api/v1/health';
    if (authPaths) {
      const pinHeader = request.headers.get('X-Kurova-Pin');
      const storedPin = env.KUROVA_PIN;
      if (!storedPin || !pinHeader || !constantTimeCompare(pinHeader, storedPin)) {
        return new Response(
          JSON.stringify({ error: 'Unauthorized: Invalid or missing KUROVA_PIN' }),
          { headers: { 'Content-Type': 'application/json', ...corsHeaders }, status: 401 }
        );
      }
    }

    // === Multi-Provider Failover Router ===
    async function routeAI(message, context = {}) {
      const providers = [
        { name: 'gemini', key: env.GEMINI_API_KEY, fn: routeGemini },
        { name: 'nvidia', key: env.NVIDIA_API_KEY, fn: routeNvidia },
        { name: 'openrouter', key: env.OPENROUTER_API_KEY, fn: routeOpenRouter },
      ];

      let lastError = null;
      for (const provider of providers) {
        if (!provider.key) {
          lastError = new Error(`Missing ${provider.name} API key`);
          continue;
        }
        try {
          const result = await provider.fn(message, context);
          return { success: true, provider: provider.name, ...result };
        } catch (e) {
          lastError = e;
          // Continue to next provider on error
        }
      }
      return { success: false, error: lastError.message, provider: null };
    }

    // Gemini multimodal route
    async function routeGemini(message, context) {
      const apiKey = env.GEMINI_API_KEY;
      // Use Gemini 1.5 Flash for text, or multimodal for vision
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`;
      
      const textParts = typeof message === 'string' ? [message] : [message.text || JSON.stringify(message)];
      
      const payload = {
        contents: [{
          role: 'user',
          parts: textParts.map(t => ({ text: t.trim() }))
        }],
      };
      
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      
      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Gemini ${response.status}: ${errText}`);
      }
      
      const data = await response.json();
      const reply = data.candidates?.[0]?.content?.parts?.[0]?.text || 'No response from Gemini';
      const latencyMs = response.headers.get('x-request-time') || '0';
      
      return { reply, latencyMs };
    }

    // NVIDIA NIM route (OpenAI-compatible)
    async function routeNvidia(message, context) {
      const apiKey = env.NVIDIA_API_KEY;
      const endpoint = 'https://integrate.api.nvidia.com/v1/chat/completions';
      
      const payload = {
        model: 'NVIDIA/Nemotron',
        messages: [{ role: 'user', content: typeof message === 'string' ? message : message.text || JSON.stringify(message) }],
        temperature: 0.7,
      };
      
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
      });
      
      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`NVIDIA ${response.status}: ${errText}`);
      }
      
      const data = await response.json();
      const reply = data.choices?.[0]?.message?.content || 'No response from NVIDIA';
      const latencyMs = '0';
      
      return { reply, latencyMs };
    }

    // OpenRouter route with :free tier
    async function routeOpenRouter(message, context) {
      const apiKey = env.OPENROUTER_API_KEY;
      const endpoint = 'https://openrouter.ai/api/v1/chat/completions';
      
      const payload = {
        model: 'anthropic/claude-3-haiku:free',
        messages: [{ role: 'user', content: typeof message === 'string' ? message : message.text || JSON.stringify(message) }],
        temperature: 0.7,
      };
      
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
      });
      
      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`OpenRouter ${response.status}: ${errText}`);
      }
      
      const data = await response.json();
      const reply = data.choices?.[0]?.message?.content || 'No response from OpenRouter';
      const latencyMs = '0';
      
      return { reply, latencyMs };
    }

    // Constant-time comparison to prevent timing attacks
    function constantTimeCompare(a, b) {
      if (a.length !== b.length) return false;
      let result = 0;
      for (let i = 0; i < a.length; i++) {
        result |= a.charCodeAt(i) ^ b.charCodeAt(i);
      }
      return result === 0;
    }

    // === Specialist Agent Endpoint ===
    async function runSpecialistAgent(body) {
      const { message, requested_agent, context } = body;
      if (!message) {
        return { error: 'Missing "message" field' };
      }

      // Intent classification when "auto"
      let agentUsed = requested_agent;
      let reasoningSteps = [];
      
      if (requested_agent === 'auto') {
        // Simple intent classification
        const lowerMsg = message.toLowerCase();
        if (/research|find|information|study/i.test(lowerMsg)) {
          agentUsed = 'research';
          reasoningSteps = ['Classified intent: research request'];
        } else if (/business|proposal|deal|contract/i.test(lowerMsg)) {
          agentUsed = 'business';
          reasoningSteps = ['Classified intent: business request'];
        } else if (/outreach|draft|message|whatsapp|email/i.test(lowerMsg)) {
          agentUsed = 'outreach';
          reasoningSteps = ['Classified intent: outreach request'];
        } else if (/studio|proposal|brief|report/i.test(lowerMsg)) {
          agentUsed = 'studio';
          reasoningSteps = ['Classified intent: studio proposal request'];
        } else if (/reply|response|answer/i.test(lowerMsg)) {
          agentUsed = 'reply';
          reasoningSteps = ['Classified intent: reply request'];
        } else if (/guardian|audit|log|approve/i.test(lowerMsg)) {
          agentUsed = 'guardian';
          reasoningSteps = ['Classified intent: guardian request'];
        } else {
          agentUsed = 'research';
          reasoningSteps = ['No specific intent detected, defaulting to research'];
        }
      }

      // Route to appropriate provider
      const aiResult = await routeAI(message, context);
      reasoningSteps.push(`Routed via ${aiResult.provider} provider`);

      let reply = aiResult.reply || '';
      let suggestedActions = [];

      // Add agent-specific suggestions
      if (agentUsed === 'outreach') {
        suggestedActions = ['Review draft', 'Edit and send', 'Schedule follow-up'];
      } else if (agentUsed === 'studio') {
        suggestedActions = ['Copy markdown', 'Export PDF', 'Share proposal'];
      } else if (agentUsed === 'research') {
        suggestedActions = ['View sources', 'Run follow-up research', 'Save to CRM'];
      }

      return {
        agent_used: agentUsed,
        reasoning_steps: reasoningSteps,
        reply,
        suggested_actions: suggestedActions,
      };
    }

    // === Vision Endpoint ===
    async function handleVision(body) {
      const { image, prompt } = body;
      if (!image || !prompt) {
        return { error: 'Missing image or prompt' };
      }

      // Extract base64 data and compress via canvas
      const base64Data = image.replace(/^data:image\/jpeg;base64,/, '').replace(/^data:image\/png;base64,/, '');
      const binaryString = atob(base64Data);
      const bytes = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }

      // Use Gemini multimodal
      const apiKey = env.GEMINI_API_KEY;
      if (!apiKey) {
        return { error: 'Gemini API key not configured' };
      }

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`;
      
      const payload = {
        contents: [{
          role: 'user',
          parts: [
            { text: prompt },
            { inline_data: { mime_type: 'image/jpeg', data: base64Data } }
          ]
        }],
      };
      
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      
      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Vision Gemini ${response.status}: ${errText}`);
      }
      
      const data = await response.json();
      const reply = data.candidates?.[0]?.content?.parts?.[0]?.text || 'No vision analysis';
      
      return { reply };
    }

    // === Outreach Draft Endpoint ===
    async function handleOutreachDraft(body) {
      const { lead, memoryContext, tone } = body;
      if (!lead) {
        return { error: 'Missing lead data' };
      }

      const toneSettings = tone || 'short friendly';
      const message = `Create a ${toneSettings} outreach draft for: ${lead.name || 'Unknown'} (${lead.handle || 'no contact'}). ` +
        `Business: ${lead.business || 'N/A'}. Context: ${memoryContext || 'No additional context'}. ` +
        `Include a call-to-action and contact handle.`;

      const aiResult = await routeAI(message);
      
      return {
        draft: aiResult.reply || `Outreach draft for ${lead.name || 'Unknown'}`,
        lead_id: lead.id,
        provider_used: aiResult.provider,
      };
    }

    // === Studio Generator Endpoint ===
    async function handleStudioGenerate(body) {
      const { type, topic, context } = body;
      if (!type) {
        return { error: 'Missing "type" field' };
      }

      const types = ['proposal', 'pitch', 'briefing', 'report'];
      const generatorType = types.includes(type) ? type : 'proposal';
      
      const message = `Generate a clean Markdown ${generatorType} about: ${topic || 'TM Legacy project'}. ` +
        `${context || 'Focus on practical, actionable content with clear structure.'}`;

      const aiResult = await routeAI(message);
      
      return {
        markdown: aiResult.reply || `# ${generatorType} Title\n\nGenerated for TM Legacy V0.15`,
        type: generatorType,
        topic: topic || 'TM Legacy',
      };
    }

    // Route based on path
    let routeResult = null;

    // POST /api/v1/agents/run
    if (path === '/api/v1/agents/run' && method === 'POST') {
      try {
        const body = await request.json();
        routeResult = await runSpecialistAgent(body);
      } catch (e) {
        routeResult = { error: str(e) };
      }
    }
    // POST /api/v1/vision
    else if (path === '/api/v1/vision' && method === 'POST') {
      try {
        const body = await request.json();
        routeResult = await handleVision(body);
      } catch (e) {
        routeResult = { error: str(e) };
      }
    }
    // POST /api/v1/outreach/draft
    else if (path === '/api/v1/outreach/draft' && method === 'POST') {
      try {
        const body = await request.json();
        routeResult = await handleOutreachDraft(body);
      } catch (e) {
        routeResult = { error: str(e) };
      }
    }
    // POST /api/v1/studio/generate
    else if (path === '/api/v1/studio/generate' && method === 'POST') {
      try {
        const body = await request.json();
        routeResult = await handleStudioGenerate(body);
      } catch (e) {
        routeResult = { error: str(e) };
      }
    }
    // Default 404
    else {
      routeResult = { error: 'Not found' };
    }

    return new Response(
      JSON.stringify({ ...routeResult, success: routeResult.error ? false : true }),
      {
        headers: { 'Content-Type': 'application/json', ...corsHeaders },
        status: routeResult.error ? 400 : 200,
      }
    );
  },
};

// Helper to convert error to string
function str(e) {
  return e instanceof Error ? e.message : String(e);
}

// Constant-time comparison (already defined above, kept for reference)