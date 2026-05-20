// DOM elements
const messagesContainer = document.getElementById('messages');
const userInput = document.getElementById('userInput');
const sendBtn = document.getElementById('sendBtn');

// Conversation history (system prompt is injected by server)
let conversation = [];

// Initialize analytics
if (window.analytics) {
    window.analytics.initAnalytics();
}

// Scroll to bottom of messages
function scrollToBottom() {
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

// Add message to chat UI
function addMessage(role, content) {
    const messageDiv = document.createElement('div');
    messageDiv.className = `message ${role}`;
    messageDiv.innerHTML = `<p>${content}</p>`;
    messagesContainer.appendChild(messageDiv);
    scrollToBottom();
}

// Show typing indicator
function showTyping() {
    const typingDiv = document.createElement('div');
    typingDiv.className = 'message bot typing';
    typingDiv.id = 'typingIndicator';
    typingDiv.innerHTML = '<div class="typing"><span></span><span></span><span></span></div>';
    messagesContainer.appendChild(typingDiv);
    scrollToBottom();
}

// Remove typing indicator
function hideTyping() {
    const typingIndicator = document.getElementById('typingIndicator');
    if (typingIndicator) {
        typingIndicator.remove();
    }
}

// Send message to server and get response
async function sendMessage() {
    const message = userInput.value.trim();
    if (!message) return;

    // Disable input while waiting
    userInput.disabled = true;
    sendBtn.disabled = true;

    // Add user message
    addMessage('user', message);
    userInput.value = '';

    // Add to conversation history
    conversation.push({ role: "user", content: message });

    // Show typing indicator
    showTyping();

    try {
        // Record user message to analytics
        if (window.analytics) {
            window.analytics.recordMessage('user', message);
        }

        const response = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ conversation })
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const data = await response.json();

        if (data.error) {
            hideTyping();
            addMessage('bot', `Error: ${data.error}${data.details ? ' - ' + JSON.stringify(data.details) : ''}${data.status ? ' (status: ' + data.status + ')' : ''}`);
            return;
        }

        // Add bot response
        hideTyping();
        addMessage('bot', data.response);

        // Record bot message and reasoning to analytics (not displayed in chat)
        if (window.analytics && data.reasoning) {
            window.analytics.recordMessage('bot', data.response, { reasoning: data.reasoning });
        } else if (window.analytics) {
            window.analytics.recordMessage('bot', data.response);
        }

        // Update conversation history (store full response for context)
        conversation.push({ role: "assistant", content: data.response });

    } catch (error) {
        hideTyping();
        console.error('Error:', error);
        addMessage('bot', `Sorry, I encountered an error: ${error.message}`);
    } finally {
        userInput.disabled = false;
        sendBtn.disabled = false;
        userInput.focus();
    }
}

// Event listeners
sendBtn.addEventListener('click', sendMessage);

userInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
        sendMessage();
    }
});

// Initialize
addMessage('system', 'Chat ready! Type your message below.');
scrollToBottom();
