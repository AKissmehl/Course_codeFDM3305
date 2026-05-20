// Analytics data - tracks conversation metadata
let analyticsData = {
    messages: [],
    latestReasoning: '',
    actors: {
        user: { count: 0, decisions: [], decisionCounts: {} },
        bot: { count: 0, decisions: [], decisionCounts: {} },
        teacher: { count: 0, decisions: [], classification: null }
    },
    systemPrompt: '',
    systemPromptEvaluation: null,
    sessionSummary: '',
    decisions: [],
    turnCount: 0,
    topics: []
};

// Actor definitions
const ACTORS = {
    user: {
        name: 'User',
        description: 'Human user who interacts with the chatbot by sending messages',
        color: '#4a4a8a',
        role: 'Initiator - Asks questions and provides input'
    },
    bot: {
        name: 'Chatbot',
        description: 'AI assistant that responds to user messages based on system prompt',
        color: '#2a9d8f',
        role: 'Responder - Generates answers and information'
    },
    teacher: {
        name: 'Teacher',
        description: 'System administrator who configures the bot via system prompt',
        color: '#e76f51',
        role: 'Configurator - Sets rules and context for the bot'
    }
};

// Decision type descriptions
const DECISION_TYPES = {
    information: 'Seeking or providing factual information',
    instruction: 'Requesting or giving step-by-step guidance',
    analysis: 'Comparing, evaluating, or critically examining',
    opinion: 'Expressing beliefs, suggestions, or recommendations',
    calculation: 'Performing mathematical or logical computation',
    definition: 'Clarifying terminology or meanings',
    creative: 'Generating original content or ideas',
    decision: 'Making choices or weighing options',
    general: 'General conversation or uncategorized',
    technical: 'Technical or programming-related',
    problem: 'Problem-solving or debugging'
};

// Record a message for analytics
function recordMessage(role, content, metadata = {}) {
    const entry = {
        role,
        content,
        timestamp: new Date().toISOString(),
        metadata
    };
    
    // If this is a bot message with reasoning, store it for potential display
    if (role === 'bot' && metadata.reasoning) {
        entry.reasoning = metadata.reasoning;
        // Store latest reasoning separately for easy access
        analyticsData.latestReasoning = metadata.reasoning;
    }
    
    analyticsData.messages.push(entry);
    
    if (analyticsData.actors[role]) {
        analyticsData.actors[role].count++;
    }
    
    updateAnalyticsDisplay();
}

// Update the analytics panel display
function updateAnalyticsDisplay() {
    const panel = document.querySelector('.analytics-panel');
    if (!panel) return;

    let html = `
        <h2>Agency Analysis</h2>
        <p style="margin-bottom: 20px; color: #666;">
            This system has 3 actors with decision-making agency:
        </p>
    `;

    // Build integrated actor + decision cards
    html += '<div class="actor-grid">';
    
    for (const [key, actor] of Object.entries(ACTORS)) {
        const data = analyticsData.actors[key];
        const decisionCounts = data.decisionCounts || {};
        
        let decisionsHtml = '';
        if (Object.keys(decisionCounts).length > 0) {
            decisionsHtml = '<div class="decision-breakdown" style="margin-top: 10px;">';
            decisionsHtml += '<strong>Decisions:</strong> ';
            decisionsHtml += Object.entries(decisionCounts)
                .map(([type, count]) => `<span class="decision-tag" style="background: ${actor.color}20; color: ${actor.color}; padding: 2px 6px; border-radius: 3px; margin: 2px;">${type}: ${count}</span>`)
                .join('');
            decisionsHtml += '</div>';
        }
        
        // Add system prompt classification to teacher
        let extraInfo = '';
        if (key === 'teacher' && analyticsData.actors.teacher.classification) {
            const classification = analyticsData.actors.teacher.classification;
            extraInfo = `<div class="classification-info" style="margin-top: 10px; font-size: 0.85em;">
                <strong>Prompt Type:</strong> <span style="color: ${actor.color};">${classification}</span>
            </div>`;
        }
        
        html += `
            <div class="actor-card" style="border-top: 4px solid ${actor.color}">
                <h3>${actor.name}</h3>
                <p class="role">${actor.role}</p>
                <p class="description">${actor.description}</p>
                <div class="stats">
                    <span class="stat">Messages: ${data.count}</span>
                </div>
                ${decisionsHtml}
                ${extraInfo}
            </div>
        `;
    }
    
    html += '</div>';

    // Add flow diagram
    html += `
        <div class="flow-diagram" style="margin-top: 30px;">
            <h3>Decision Flow</h3>
            <p style="text-align: center; margin: 15px 0;">
                <span class="flow-node" style="background: ${ACTORS.teacher.color}">Teacher</span>
                → <span class="flow-node" style="background: ${ACTORS.bot.color}">Bot</span>
                ↔ <span class="flow-node" style="background: ${ACTORS.user.color}">User</span>
            </p>
            <p style="font-size: 0.9em; color: #666; text-align: center;">
                Teacher configures Bot → Bot responds to User → User interacts with Bot
            </p>
        </div>
    `;

    // Add system prompt evaluation if available
    if (analyticsData.systemPromptEvaluation) {
        html += `
            <div class="section" style="margin-top: 30px;">
                <h3>System Prompt Evaluation</h3>
                <div class="eval-box">${analyticsData.systemPromptEvaluation}</div>
            </div>
        `;
    }

    // Add conversation summary with topics and reasoning at the top
    if (analyticsData.sessionSummary || analyticsData.topics.length > 0) {
        html += `
            <div class="section" style="margin-top: 20px;">
                <h3>Conversation Summary</h3>
        `;
        
        // Extract reasoning from summary if present
        const reasoningMatch = analyticsData.sessionSummary ? analyticsData.sessionSummary.match(/Latest reasoning: (.*?)(?=\.|$)/) : null;
        const hasReasoning = reasoningMatch && reasoningMatch[1];
        
        if (hasReasoning) {
            html += `<div class="reasoning-highlight" style="margin-bottom: 10px; padding: 8px; background: #fff3cd; border-left: 3px solid #ffc107; border-radius: 4px;">`;
            html += `<strong style="color: #856404;">🤖 Latest Reasoning:</strong> ${reasoningMatch[1]}`;
            html += `</div>`;
        }
        
        if (analyticsData.topics.length > 0) {
            html += `<div style="margin-bottom: 10px;">`;
            html += `<strong>Detected Topics:</strong> `;
            html += analyticsData.topics.map(t => `<span class="topic-tag">${t}</span>`).join(' ');
            html += `</div>`;
        }
        
        if (analyticsData.sessionSummary) {
            // Show full summary (without the reasoning prefix to avoid duplication)
            const summaryWithoutReasoning = analyticsData.sessionSummary.replace(/Latest reasoning:.*?\. /, '');
            html += `<div class="summary-box">${summaryWithoutReasoning}</div>`;
        }
        
        html += `</div>`;
    }

    panel.innerHTML = html;
}

// Fetch session data from server
async function fetchSessionData() {
    try {
        const response = await fetch('/api/session');
        if (response.ok) {
            const data = await response.json();
            analyticsData.sessionSummary = data.summary || '';
            analyticsData.decisions = data.decisions || [];
            analyticsData.turnCount = data.turnCount || 0;
            analyticsData.systemPromptEvaluation = data.systemPromptEvaluation || null;
            analyticsData.topics = data.topics || [];
            
            // Update teacher classification
            if (data.systemPromptClassification) {
                analyticsData.actors.teacher.classification = data.systemPromptClassification;
            }
            
            // Update decision counts for user and bot
            const userDecisionCounts = {};
            const botDecisionCounts = {};
            analyticsData.decisions.forEach(d => {
                userDecisionCounts[d.userDecision] = (userDecisionCounts[d.userDecision] || 0) + 1;
                botDecisionCounts[d.botDecision] = (botDecisionCounts[d.botDecision] || 0) + 1;
            });
            analyticsData.actors.user.decisionCounts = userDecisionCounts;
            analyticsData.actors.bot.decisionCounts = botDecisionCounts;
            
            updateAnalyticsDisplay();
        }
    } catch (error) {
        console.log('Could not fetch session data:', error);
    }
}

// Initialize analytics
function initAnalytics() {
    // Load system prompt from server if available
    fetch('/api/config')
        .then(res => res.json())
        .then(config => {
            if (config.SYSTEM_PROMPT) {
                analyticsData.systemPrompt = config.SYSTEM_PROMPT;
                analyticsData.actors.teacher.decisions.push('Set system prompt');
                analyticsData.actors.teacher.count++;
            }
        })
        .catch(() => {
            // Use default if server doesn't provide config
        })
        .finally(() => {
            // Fetch session data and display
            fetchSessionData();
            
            // Poll for updates every 2 seconds
            setInterval(fetchSessionData, 2000);
        });
}

// Expose to global scope for app.js to use
window.analytics = {
    recordMessage,
    initAnalytics,
    updateAnalyticsDisplay,
    fetchSessionData
};
