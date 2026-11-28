import React, { useEffect, useRef, useState } from 'react';
import { Bot, Loader2, MessageCircle, Send, Sparkles, X } from 'lucide-react';

type ChatMessage = { role: 'user' | 'assistant'; content: string };

const SUGGESTIONS = [
  'How do I book a slot?',
  'What is a digital token?',
  'How is my waiting time calculated?',
  'How do walk-in tokens work?'
];

const WELCOME: ChatMessage = {
  role: 'assistant',
  content: "Hi! I'm the MediQueue assistant. I can help you book slots, understand tokens, track queues and use the dashboard. What would you like to know?"
};

export const ChatBot: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen || !scrollRef.current) return;
    scrollRef.current.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, isOpen, error]);

  const sendMessage = async (text: string) => {
    const content = text.trim();
    if (!content || isSending) return;

    const history: ChatMessage[] = [...messages, { role: 'user', content }];
    setMessages(history);
    setInput('');
    setError('');
    setIsSending(true);

    let errorMessage = 'Cannot reach the assistant. Make sure the backend is running, then try again.';

    try {
      const response = await fetch('/api/v1/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: history.slice(-12).map(({ role, content: message }) => ({ role, content: message }))
        })
      });

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        errorMessage = 'Chat API is not reachable. Restart the backend with `npm run dev` from the MEDIQUEUE folder.';
        throw new Error(errorMessage);
      }

      const payload = await response.json() as {
        success?: boolean;
        data?: { reply?: string };
        error?: string;
      };
      const reply = payload.data?.reply;

      if (!response.ok || !payload.success || !reply) {
        errorMessage = payload.error || 'Something went wrong. Please try again.';
        throw new Error(errorMessage);
      }

      setMessages((previous) => [...previous, { role: 'assistant', content: reply }]);
    } catch {
      setError(errorMessage);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <>
      {isOpen && (
        <section
          aria-label="MediQueue AI assistant"
          className="fixed bottom-36 right-4 z-50 flex h-[min(520px,calc(100vh-11rem))] w-[calc(100%-2rem)] max-w-sm flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-black/20 md:bottom-24 md:right-6"
        >
          <header className="flex items-center gap-3 bg-slate-900 px-4 py-3 text-white">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-burgundy-600">
              <Bot className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 text-sm font-bold">
                MediQueue Assistant
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              </span>
              <span className="block text-[11px] text-slate-300">Ask me anything about the app</span>
            </span>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="rounded-lg p-1.5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
              aria-label="Close chat"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto bg-ivory-50 px-3.5 py-4">
            {messages.map((message, index) => (
              <div
                key={`${message.role}-${index}`}
                className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <p
                  className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-xs leading-relaxed shadow-sm ${
                    message.role === 'user'
                      ? 'rounded-br-sm bg-burgundy-600 text-white'
                      : 'rounded-bl-sm border border-slate-200 bg-white text-slate-800'
                  }`}
                >
                  {message.content}
                </p>
              </div>
            ))}

            {messages.length === 1 && (
              <div className="space-y-1.5 pt-1">
                <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <Sparkles className="h-3 w-3" /> Suggested questions
                </p>
                {SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => sendMessage(suggestion)}
                    className="block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-[11px] text-slate-700 transition-colors hover:border-burgundy-400 hover:bg-burgundy-50"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            )}

            {isSending && (
              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Thinking...
              </div>
            )}

            {error && (
              <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700">
                {error}
              </p>
            )}
          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              sendMessage(input);
            }}
            className="flex items-center gap-2 border-t border-slate-200 bg-white px-3 py-2.5"
          >
            <input
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Type your question..."
              maxLength={2000}
              aria-label="Chat message"
              className="min-w-0 flex-1 rounded-full border border-slate-200 bg-ivory-50 px-3.5 py-2 text-xs text-slate-800 outline-none transition-colors focus:border-burgundy-500"
            />
            <button
              type="submit"
              disabled={isSending || !input.trim()}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-burgundy-600 text-white transition-colors hover:bg-burgundy-700 disabled:cursor-not-allowed disabled:opacity-50"
              aria-label="Send message"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
          <p className="bg-white px-3 pb-2 text-center text-[10px] text-slate-400">
            AI assistant · informational only, not medical advice
          </p>
        </section>
      )}

      <button
        type="button"
        onClick={() => setIsOpen((previous) => !previous)}
        aria-label={isOpen ? 'Close AI assistant' : 'Open AI assistant'}
        aria-expanded={isOpen}
        className="fixed bottom-20 right-4 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-burgundy-600 text-white shadow-lg shadow-burgundy-900/30 transition-transform hover:scale-105 hover:bg-burgundy-700 md:bottom-6 md:right-6"
      >
        {isOpen ? <X className="h-6 w-6" /> : <MessageCircle className="h-6 w-6" />}
      </button>
    </>
  );
};
