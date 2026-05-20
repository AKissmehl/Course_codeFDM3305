const express = require('express');
const path = require('path');
const fetch = require('node-fetch');
const fs = require('fs');

// Verify fetch is available
if (typeof fetch !== 'function') {
    console.error('node-fetch is not loaded correctly. Run: npm install');
    process.exit(1);
}

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json());
app.use(express.static(__dirname));

// CORS middleware for development
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type');
    next();
});

// Load config from file
let config = {};
try {
    const configData = fs.readFileSync('config.json', 'utf8');
    config = JSON.parse(configData);
} catch (err) {
    console.log('No config.json found, using environment variables');
}

// Mistral API configuration (env var takes precedence)
const MISTRAL_API_KEY = process.env.MISTRAL_API_KEY || config.MISTRAL_API_KEY || 'your-api-key-here';
const SYSTEM_PROMPT = process.env.SYSTEM_PROMPT || config.SYSTEM_PROMPT || 'You are a helpful assistant.';
const RESPONSE_FORMAT = process.env.RESPONSE_FORMAT || config.RESPONSE_FORMAT || '';
const MISTRAL_API_URL = 'https://api.mistral.ai/v1/chat/completions';

// Session state for analytics
let sessionData = {
    decisions: [],
    summary: '',
    turnCount: 0,
    systemPromptEvaluated: false,
    systemPromptEvaluation: null,
    systemPromptClassification: null,
    topics: [],
    allMessages: []
};

// Validate API key
if (MISTRAL_API_KEY === 'your-api-key-here') {
    console.warn('⚠️  WARNING: Using placeholder API key. Set MISTRAL_API_KEY in config.json or environment variable.');
}

// Helper: Parse structured response (MESSAGE + REASONING)
function parseStructuredResponse(text) {
    const messageMatch = text.match(/MESSAGE:\s*(.*?)(?=\nREASONING:|$)/s);
    const reasoningMatch = text.match(/REASONING:\s*(.*)/s);
    
    return {
        message: messageMatch ? messageMatch[1].trim() : text,
        reasoning: reasoningMatch ? reasoningMatch[1].trim() : ''
    };
}

// Helper: Simple PII removal (emails, phone numbers, etc.)
function removePII(text) {
    if (!text) return '';
    
    return text
        // Remove emails
        .replace(/\b[\w.-]+@[\w.-]+\.\w+\b/gi, '[EMAIL]')
        // Remove phone numbers
        .replace(/\b\d{3}[-.]?\d{3}[-.]?\d{4}\b/g, '[PHONE]')
        // Remove common PII patterns
        .replace(/\b\d{4}[-.]?\d{4}[-.]?\d{4}[-.]?\d{4}\b/g, '[ID]')
        // Remove IP addresses
        .replace(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g, '[IP]');
}

// Helper: Classify decision type from reasoning
function classifyDecision(text) {
    if (!text) return 'general';
    const lowerText = text.toLowerCase();
    
    const classifiers = {
        'information': ['info', 'explain', 'describe', 'tell me', 'what is', 'who is', 'information', 'facts', 'data'],
        'instruction': ['how to', 'steps', 'guide', 'tutorial', 'instruct', 'teach', 'help me'],
        'analysis': ['analyze', 'compare', 'evaluate', 'assess', 'review', ' pros ', ' cons ', 'vs ', 'versus'],
        'opinion': ['think', 'believe', 'opinion', 'suggest', 'recommend', 'advice', 'should'],
        'calculation': ['calculate', 'math', 'compute', 'number', 'formula', 'solve', 'equation'],
        'definition': ['define', 'meaning', 'what does', 'terminology', 'term', 'definition'],
        'creative': ['write', 'create', 'compose', 'story', 'poem', 'ideas', 'imagine', 'invent'],
        'decision': ['choose', 'decide', 'should i', 'option', 'prefer', 'which', 'pick'],
        'technical': ['code', 'program', 'javascript', 'python', 'api', 'function', 'algorithm'],
        'problem': ['fix', 'error', 'bug', 'issue', 'problem', 'help', 'broken']
    };
    
    for (const [category, keywords] of Object.entries(classifiers)) {
        for (const keyword of keywords) {
            if (lowerText.includes(keyword)) {
                return category;
            }
        }
    }
    
    return 'general';
}

// Helper: Extract topics from conversation
function extractTopics(messages) {
    if (!messages || messages.length === 0) return [];
    
    const allText = messages.map(m => m.content).join(' ').toLowerCase();
    
    const topicKeywords = {
        'technology': ['tech', 'technology', 'computer', 'software', 'hardware', 'ai', 'ml'],
        'programming': ['code', 'program', 'javascript', 'python', 'java', 'c++', 'api'],
        'science': ['science', 'physics', 'chemistry', 'biology', 'math'],
        'business': ['business', 'company', 'startup', 'money', 'finance', 'market'],
        'education': ['learn', 'study', 'teach', 'education', 'school', 'university'],
        'health': ['health', 'medical', 'doctor', 'fitness', 'diet'],
        'entertainment': ['movie', 'music', 'game', 'fun', 'entertainment'],
        'travel': ['travel', 'trip', 'visit', 'country', 'city'],
        'food': ['food', 'recipe', 'cook', 'restaurant'],
        'general': ['hello', 'hi', 'hey', 'thanks', 'thank']
    };
    
    const topics = new Set();
    for (const [topic, keywords] of Object.entries(topicKeywords)) {
        for (const keyword of keywords) {
            if (allText.includes(keyword)) {
                topics.add(topic);
                break;
            }
        }
    }
    
    return Array.from(topics);
}

// Helper: Update session summary
function updateSessionSummary(userMessage, botResponse, botReasoning) {
    sessionData.turnCount++;
    
    // Store all messages for topic extraction
    sessionData.allMessages.push(
        { role: 'user', content: userMessage },
        { role: 'assistant', content: botResponse, reasoning: botReasoning }
    );
    
    // Classify the user's intent and bot's decision
    const userDecision = classifyDecision(userMessage);
    const botDecision = classifyDecision(botReasoning || '');
    
    sessionData.decisions.push({
        turn: sessionData.turnCount,
        user: removePII(userMessage),
        userDecision: userDecision,
        bot: removePII(botResponse),
        botDecision: botDecision,
        reasoning: removePII(botReasoning || ''),
        timestamp: new Date().toISOString()
    });
    
    // Extract topics periodically (every 3 turns or at end)
    if (sessionData.turnCount % 3 === 0 || sessionData.turnCount === 1) {
        sessionData.topics = extractTopics(sessionData.allMessages);
    }
    
    // Generate summary with PII removed - put reasoning at the top
    const decisionCounts = {};
    sessionData.decisions.forEach(d => {
        decisionCounts[d.userDecision] = (decisionCounts[d.userDecision] || 0) + 1;
        decisionCounts[d.botDecision] = (decisionCounts[d.botDecision] || 0) + 1;
    });
    
    const topicList = sessionData.topics.length > 0 
        ? `Topics: ${sessionData.topics.join(', ')}. ` 
        : '';
    
    // Build reasoning summary from latest reasoning
    const latestReasoning = sessionData.decisions.length > 0 
        ? sessionData.decisions[sessionData.decisions.length - 1].reasoning
        : '';
    
    const reasoningSummary = latestReasoning 
        ? `Latest reasoning: ${latestReasoning.substring(0, 200)}${latestReasoning.length > 200 ? '...' : ''}. `
        : '';
    
    sessionData.summary = `${reasoningSummary}${topicList}Session: ${sessionData.turnCount} turns. ` +
        `User decisions: ${JSON.stringify(decisionCounts)}. ` +
        `Bot decisions: ${JSON.stringify(decisionCounts)}.`;
}

// Serve HTML file
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// Config endpoint - for analytics to fetch system prompt
app.get('/api/config', (req, res) => {
    res.json({
        SYSTEM_PROMPT: SYSTEM_PROMPT
    });
});

// Session analytics endpoint
app.get('/api/session', (req, res) => {
    res.json({
        summary: sessionData.summary,
        decisions: sessionData.decisions,
        turnCount: sessionData.turnCount,
        systemPromptEvaluation: sessionData.systemPromptEvaluation,
        systemPromptClassification: sessionData.systemPromptClassification,
        topics: sessionData.topics
    });
});

// Reset session endpoint
app.post('/api/session/reset', (req, res) => {
    sessionData = {
        decisions: [],
        summary: '',
        turnCount: 0,
        systemPromptEvaluated: false,
        systemPromptEvaluation: null
    };
    res.json({ status: 'ok', message: 'Session reset' });
});

// Chat endpoint
app.post('/api/chat', async (req, res) => {
    try {
        console.log('Request body:', JSON.stringify(req.body, null, 2));
        const { conversation } = req.body;

        if (!conversation || !Array.isArray(conversation)) {
            return res.status(400).json({ error: 'Invalid conversation format' });
        }

        // Inject system prompt and response format as first message
        const systemMessage = RESPONSE_FORMAT 
            ? `${SYSTEM_PROMPT}\n\n${RESPONSE_FORMAT}`
            : SYSTEM_PROMPT;
        
        const messagesToSend = [
            { role: 'system', content: systemMessage },
            ...conversation
        ];

        // Evaluate and classify system prompt on first turn
        if (!sessionData.systemPromptEvaluated && conversation.length > 0) {
            console.log('Evaluating and classifying system prompt...');
            const evalMessages = [
                { role: 'system', content: 'You are an AI assistant evaluating system prompts.' },
                { role: 'user', content: `Evaluate this system prompt: "${SYSTEM_PROMPT}"\n\nProvide a brief analysis of what kind of behavior this prompt will produce, focusing on the LLM and User relationship.` }
            ];
            
            try {
                const evalResponse = await fetch(MISTRAL_API_URL, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${MISTRAL_API_KEY}`
                    },
                    body: JSON.stringify({
                        model: 'mistral-tiny',
                        messages: evalMessages
                    })
                });
                
                if (evalResponse.ok) {
                    const evalData = await evalResponse.json();
                    sessionData.systemPromptEvaluation = evalData.choices[0].message.content;
                    // Classify the system prompt
                    sessionData.systemPromptClassification = classifyDecision(SYSTEM_PROMPT);
                    console.log('System prompt evaluated and classified:', sessionData.systemPromptClassification);
                }
            } catch (e) {
                console.log('System prompt evaluation failed, using default');
            }
            sessionData.systemPromptEvaluated = true;
        }

        console.log('Calling Mistral API...');
        let response;
        try {
            response = await fetch(MISTRAL_API_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${MISTRAL_API_KEY}`
                },
                body: JSON.stringify({
                    model: 'mistral-tiny',
                    messages: messagesToSend
                })
            });
        } catch (fetchError) {
            console.error('Network error:', fetchError.message);
            throw new Error(`Network error connecting to Mistral API: ${fetchError.message}`);
        }

        if (!response.ok) {
            let errorData;
            try {
                errorData = await response.json();
            } catch (e) {
                errorData = { error: await response.text() };
            }
            console.error('Mistral API error:', response.status, errorData);
            return res.status(response.status).json({ 
                error: 'Mistral API error', 
                status: response.status,
                details: errorData 
            });
        }

        let data;
        try {
            data = await response.json();
        } catch (parseError) {
            console.error('Failed to parse response as JSON:', await response.text());
            throw new Error('Invalid response from Mistral API');
        }

        if (!data.choices || !data.choices[0] || !data.choices[0].message) {
            console.error('Unexpected response format:', data);
            throw new Error('Unexpected response format from Mistral API');
        }

        const fullBotResponse = data.choices[0].message.content;
        
        // Parse structured response
        const parsedResponse = parseStructuredResponse(fullBotResponse);
        const botMessage = parsedResponse.message || fullBotResponse;
        const botReasoning = parsedResponse.reasoning || '';

        // Get user's last message for context
        const userMessages = conversation.filter(m => m.role === 'user');
        const lastUserMessage = userMessages.length > 0 ? userMessages[userMessages.length - 1].content : '';

        // Update session summary with decision classification
        if (lastUserMessage) {
            updateSessionSummary(lastUserMessage, botMessage, botReasoning);
        }

        res.json({ 
            response: botMessage,
            reasoning: botReasoning,
            fullResponse: fullBotResponse
        });

    } catch (error) {
        console.error('Error in /api/chat:', error.message, error.stack);
        res.status(500).json({ 
            error: 'Internal server error',
            details: error.message,
            stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
        });
    }
});

// Start server
app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
    console.log(`Mistral API Key: ${MISTRAL_API_KEY.substring(0, 8)}...`);
    console.log('Make sure to set MISTRAL_API_KEY environment variable');
});
