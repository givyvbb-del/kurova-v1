// KUROVA V0.15 - Local Verification Tests
// Run with: node --test
// Covers PIN auth rejection, failover, multi-agent routing, and outreach draft

import { expect } from 'chai';
import fetch from 'node-fetch';

// Mock fetch for testing failover
let fetchCallCount = 0;
let mockResponses = [];

function mockFetch(input, init) {
  fetchCallCount++;
  const key = init?.headers?.['X-Kurova-Pin'] || 'none';
  
  // Check auth
  if (key !== '1234') {
    return Promise.resolve({
      ok: false,
      status: 401,
      json: () => Promise.resolve({ error: 'Unauthorized' }),
    });
  }
  
  // Return first matching mock
  for (const mock of mockResponses) {
    if (mock.path === input && (!mock.requiredKey || mock.requiredKey === init?.headers?.['X-Kurova-Provider'])) {
      return Promise.resolve(mock.response);
    }
  }
  
  return Promise.resolve({
    ok: false,
    status: 404,
    json: () => Promise.resolve({ error: 'Not found' }),
  });
}

// Test setup
before(() => {
  // Setup mock responses for failover testing
  mockResponses = [
    // Gemini - success
    {
      path: '/api/v1/agents/run',
      requiredKey: 'gemini',
      response: {
        ok: true,
        json: () => Promise.resolve({
          agent_used: 'research',
          reasoning_steps: ['Classified intent: research request'],
          reply: 'Research complete: found relevant information.',
          suggested_actions: ['View sources', 'Save to CRM'],
        }),
      },
    },
    // NVIDIA - success (fallback)
    {
      path: '/api/v1/agents/run',
      requiredKey: 'nvidia',
      response: {
        ok: true,
        json: () => Promise.resolve({
          agent_used: 'business',
          reasoning_steps: ['Classified intent: business request'],
          reply: 'Business analysis complete.',
          suggested_actions: ['Review proposal', 'Export PDF'],
        }),
      },
    },
    // OpenRouter - success (last resort)
    {
      path: '/api/v1/agents/run',
      requiredKey: 'openrouter',
      response: {
        ok: true,
        json: () => Promise.resolve({
          agent_used: 'outreach',
          reasoning_steps: ['Classified intent: outreach request'],
          reply: 'Outreach draft generated.',
          suggested_actions: ['Review draft', 'Edit and send'],
        }),
      },
    },
  ];
  
  // Mock the fetch globally
  globalThis.fetch = mockFetch;
});

describe('KUROVA V0.15 Cloudflare Worker Tests', () => {
  
  describe('PIN Authentication', () => {
    it('should reject requests without PIN', async () => {
      const response = await fetch('/api/v1/health');
      expect(response.status).to.equal(200); // Health endpoint should not require PIN
      
      const authResponse = await fetch('/api/v1/agents/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }, // No X-Kurova-Pin
        body: JSON.stringify({ message: 'test' }),
      });
      expect(authResponse.status).to.equal(401);
    });
    
    it('should accept valid PIN', async () => {
      const response = await fetch('/api/v1/agents/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Kurova-Pin': '1234',
        },
        body: JSON.stringify({ message: 'test' }),
      });
      // Should not be 401
      expect(response.status).not.to.equal(401);
    });
    
    it('should reject invalid PIN', async () => {
      const response = await fetch('/api/v1/agents/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Kurova-Pin': '0000',
        },
        body: JSON.stringify({ message: 'test' }),
      });
      expect(response.status).to.equal(401);
    });
  });

  describe('Multi-Provider Failover', () => {
    it('should try Gemini first, then NVIDIA on failure', async () => {
      // Reset call count
      fetchCallCount = 0;
      
      // Configure mocks to simulate Gemini failing, then NVIDIA succeeding
      mockResponses = [
        // Gemini fails with 429
        {
          path: '/api/v1/agents/run',
          requiredKey: 'gemini',
          response: {
            ok: false,
            status: 429,
            json: () => Promise.resolve({ error: 'Rate limited' }),
          },
        },
        // NVIDIA succeeds
        {
          path: '/api/v1/agents/run',
          requiredKey: 'nvidia',
          response: {
            ok: true,
            json: () => Promise.resolve({
              agent_used: 'business',
              reasoning_steps: ['Classified intent: business request via NVIDIA'],
              reply: 'Business analysis via NVIDIA.',
              suggested_actions: ['Review proposal'],
            }),
          },
        },
      ];
      
      const response = await fetch('/api/v1/agents/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Kurova-Pin': '1234',
        },
        body: JSON.stringify({ message: 'analyze this business deal', requested_agent: 'auto' }),
      });
      
      const data = await response.json();
      expect(data.agent_used).to.equal('business');
      expect(data.reasoning_steps).to.include('NVIDIA');
      expect(fetchCallCount).to.equal(2); // Should try both providers
    });

    it('should fallback to OpenRouter when all others fail', async () => {
      mockResponses = [
        // Gemini fails
        {
          path: '/api/v1/agents/run',
          requiredKey: 'gemini',
          response: { ok: false, status: 503, json: () => Promise.resolve({ error: 'Unavailable' }) },
        },
        // NVIDIA fails
        {
          path: '/api/v1/agents/run',
          requiredKey: 'nvidia',
          response: { ok: false, status: 503, json: () => Promise.resolve({ error: 'Unavailable' }) },
        },
        // OpenRouter succeeds
        {
          path: '/api/v1/agents/run',
          requiredKey: 'openrouter',
          response: {
            ok: true,
            json: () => Promise.resolve({
              agent_used: 'outreach',
              reasoning_steps: ['Classified intent: outreach via OpenRouter :free'],
              reply: 'OpenRouter outreach draft.',
              suggested_actions: ['Review draft'],
            }),
          },
        },
      ];
      
      const response = await fetch('/api/v1/agents/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Kurova-Pin': '1234',
        },
        body: JSON.stringify({ message: 'send whatsapp message', requested_agent: 'auto' }),
      });
      
      const data = await response.json();
      expect(data.agent_used).to.equal('outreach');
      expect(data.fallback_chain).to.include('openrouter');
    });
  });

  describe('Vision Endpoint', () => {
    it('should require image and prompt', async () => {
      const response = await fetch('/api/v1/vision', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Kurova-Pin': '1234',
        },
        body: JSON.stringify({ prompt: 'describe this' }),
      });
      expect(response.status).to.equal(400);
    });
    
    it('should succeed with valid input', async () => {
      mockResponses.push({
        path: '/api/v1/vision',
        requiredKey: 'gemini',
        response: {
          ok: true,
          json: () => Promise.resolve({ reply: 'Image shows a business document with text content.' }),
        },
      });
      
      const response = await fetch('/api/v1/vision', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Kurova-Pin': '1234',
        },
        body: JSON.stringify({ 
          image: 'data:image/jpeg;base64,abc123',
          prompt: 'describe this image',
        }),
      });
      expect(response.status).to.equal(200);
    });
  });

  describe('Outreach Draft', () => {
    it('should generate outreach draft', async () => {
      const response = await fetch('/api/v1/outreach/draft', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Kurova-Pin': '1234',
        },
        body: JSON.stringify({ 
          lead: { 
            name: 'Test Company', 
            handle: 'test@email.com', 
            business: 'TM Legacy' 
          },
          memoryContext: 'Interested in AI assistant',
          tone: 'short friendly',
        }),
      });
      
      expect(response.status).to.equal(200);
      const data = await response.json();
      expect(data.draft).to.be.a('string');
      expect(data.provider_used).to.exist;
    });
  });

  describe('Studio Generator', () => {
    it('should generate markdown proposal', async () => {
      const response = await fetch('/api/v1/studio/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Kurova-Pin': '1234',
        },
        body: JSON.stringify({ 
          type: 'proposal', 
          topic: 'TM Legacy V0.15',
          context: 'Generate a client proposal for the KUROVA personal AI system',
        }),
      });
      
      expect(response.status).to.equal(200);
      const data = await response.json();
      expect(data.markdown).to.be.a('string');
      expect(data.type).to.equal('proposal');
    });
  });

  describe('Health Endpoint', () => {
    it('should return provider flags without auth', async () => {
      const response = await fetch('/api/v1/health');
      expect(response.status).to.equal(200);
      const data = await response.json();
      expect(data).to.have.property('version', '0.15.0');
      expect(data).to.have.property('status', 'online');
      expect(data).to.have.property('providers');
      expect(typeof data.providers.gemini).to.equal('boolean');
      expect(typeof data.providers.nvidia).to.equal('boolean');
      expect(typeof data.providers.openrouter).to.equal('boolean');
    });
  });
});