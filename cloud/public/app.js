// KUROVA V0.15 - Main PWA JavaScript
// This is the bundled/inline script for the PWA

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  // Check for voice mode from URL
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get('mode') === 'voice') {
    // Auto-initialize voice mode after a brief delay
    setTimeout(initVoiceOnLoad, 1000);
  }
  
  // Initialize all modules
  initTheme();
  initNav();
  initVoiceOrb();
  initModeHandler();
});

// Voice initialization on load
function initVoiceOnLoad() {
  // Trigger voice recognition automatically
  const recognition = new (window.SpeechRecognition || window.webkitSpeechRecognition)();
  recognition.lang = 'en-US';
  recognition.continuous = false;
  recognition.interimResults = false;
  
  recognition.onstart = () => {
    showVoiceIndicator(true);
  };
  
  recognition.onresult = (event) => {
    const transcript = event.results[0][0].transcript;
    processVoiceCommand(transcript);
    hideVoiceIndicator();
  };
  
  recognition.onerror = (event) => {
    console.log('Voice recognition error:', event.error);
    hideVoiceIndicator();
  };
  
  recognition.onend = () => {
    if (!document.getElementById('voice-indicator').classList.contains('active')) {
      // Re-auto-start if still in voice mode
      setTimeout(initVoiceOnLoad, 100);
    }
  };
  
  try {
    recognition.start();
  } catch (e) {
    console.log('Voice start failed:', e.message);
  }
}

// Voice indicator
function showVoiceIndicator(active) {
  let indicator = document.getElementById('voice-indicator');
  if (!indicator) {
    indicator = document.createElement('div');
    indicator.id = 'voice-indicator';
    indicator.style = `
      position: fixed;
      top: 80px;
      left: 50%;
      transform: translateX(-50%);
      background: #64b5ff;
      color: white;
      padding: 6px 12px;
      border-radius: 20px;
      font-size: 0.75rem;
      z-index: 200;
      backdrop-filter: blur(4px);
    `;
    indicator.textContent = 'Voice Listening';
    document.body.appendChild(indicator);
  }
  if (active) {
    indicator.classList.add('active');
    indicator.style.display = 'block';
  } else {
    indicator.classList.remove('active');
    setTimeout(() => indicator.style.display = 'none', 1000);
  }
}

function hideVoiceIndicator() {
  showVoiceIndicator(false);
}

function processVoiceCommand(transcript) {
  // Send to the worker API
  const pin = localStorage.getItem('kurova-pin') || '';
  
  fetch('/api/v1/agents/run', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Kurova-Pin': pin,
    },
    body: JSON.stringify({
      message: transcript,
      requested_agent: 'auto',
    }),
  })
    .then(res => res.json())
    .then(data => {
      // Display response in a toast or update UI
      if (data.reply) {
        alert(`KUROVA: ${data.reply}`);
      }
    })
    .catch(err => {
      console.error('Voice command error:', err);
    });
}