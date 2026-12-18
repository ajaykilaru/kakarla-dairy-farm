import { FormEvent, useEffect, useRef, useState } from 'react';
import { Bot, Send, Sparkles, X } from 'lucide-react';

type Message = { role: 'user' | 'assistant'; content: string };
type Props = { token: string; role: string; open: boolean; onClose: () => void; api: (path: string, token: string, init?: RequestInit) => Promise<any> };

export function AiAssistant({ token, role, open, onClose, api }: Props) {
  const [message, setMessage] = useState('');
  const [messages, setMessages] = useState<Message[]>([{ role: 'assistant', content: 'Hello! Ask me about permitted dairy records, bills, deliveries, or forecasts.' }]);
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, loading, open]);
  const examples = role === 'super_admin'
    ? ['What is the total outstanding balance?', 'Show today’s cow milk total', 'What is tomorrow’s predicted demand?']
    : ['What is my outstanding balance?', 'How much milk did I get yesterday?', 'What is my latest bill?'];

  const ask = async (event?: FormEvent, value = message) => {
    event?.preventDefault();
    const question = value.trim();
    if (!question || loading) return;
    const prior = messages.slice(-8);
    setMessages(current => [...current, { role: 'user', content: question }]);
    setMessage(''); setLoading(true);
    try {
      const result = await api('/assistant/query', token, { method: 'POST', body: JSON.stringify({ message: question, history: prior }) });
      setMessages(current => [...current, { role: 'assistant', content: result.reply || 'I could not prepare an answer.' }]);
    } catch (error: any) {
      setMessages(current => [...current, { role: 'assistant', content: error.message || 'The assistant is unavailable right now.' }]);
    } finally { setLoading(false); }
  };

  if (!open) return null;
  return <section className="ai-assistant ai-assistant-popover" aria-label="Dairy AI assistant" aria-live="polite">
    <div className="ai-assistant-heading"><span><Bot size={19} /></span><div><b>Dairy AI Assistant</b><small>Answers from records your account can access</small></div><button className="ai-close" type="button" onClick={onClose} aria-label="Close assistant"><X size={18} /></button></div>
    <div className="ai-examples">{examples.map(example => <button key={example} type="button" disabled={loading} onClick={() => ask(undefined, example)}>{example}</button>)}</div>
    <div className="ai-messages">{messages.map((item, index) => <div key={`${index}-${item.role}`} className={`ai-message ai-message--${item.role}`}>{item.role === 'assistant' && <Sparkles size={14} />}<p>{item.content}</p></div>)}{loading && <div className="ai-message ai-message--assistant"><span className="ai-thinking">Thinking…</span></div>}<div ref={bottomRef} /></div>
    <form className="ai-form" onSubmit={ask}><input value={message} onChange={event => setMessage(event.target.value)} maxLength={300} placeholder="Ask about balances, deliveries, or milk totals…" aria-label="Ask the dairy assistant" /><button type="submit" disabled={loading || !message.trim()}>{loading ? 'Thinking…' : <><Send size={15} /> Ask</>}</button></form>
  </section>;
}
