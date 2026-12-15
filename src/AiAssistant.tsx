import { FormEvent, useState } from 'react';
import { Bot, Send, Sparkles } from 'lucide-react';

type Props = { token: string; role: string; api: (path: string, token: string, init?: RequestInit) => Promise<any> };

export function AiAssistant({ token, role, api }: Props) {
  const [message, setMessage] = useState('');
  const [reply, setReply] = useState('');
  const [loading, setLoading] = useState(false);
  const examples = role === 'super_admin'
    ? ['What is the total outstanding balance?', 'Show today’s cow milk total', 'How many customers are pending?']
    : ['What is my outstanding balance?', 'Show my recent delivery total', 'What is my latest bill?'];

  const ask = async (event?: FormEvent, value = message) => {
    event?.preventDefault();
    const question = value.trim();
    if (!question || loading) return;
    setLoading(true); setReply('');
    try {
      const result = await api('/assistant/query', token, { method: 'POST', body: JSON.stringify({ message: question }) });
      setReply(result.reply || 'I could not prepare an answer.');
      setMessage('');
    } catch (error: any) { setReply(error.message || 'The assistant is unavailable right now.'); }
    finally { setLoading(false); }
  };

  return <section className="ai-assistant" aria-label="Dairy AI assistant">
    <div className="ai-assistant-heading"><span><Bot size={19} /></span><div><b>Dairy AI Assistant</b><small>Secure answers from your permitted farm records</small></div></div>
    <div className="ai-examples">{examples.map(example => <button key={example} type="button" onClick={() => ask(undefined, example)}>{example}</button>)}</div>
    {reply && <div className="ai-reply"><Sparkles size={16} /><p>{reply}</p></div>}
    <form className="ai-form" onSubmit={ask}><input value={message} onChange={event => setMessage(event.target.value)} maxLength={300} placeholder="Ask about balances, deliveries, or milk totals…" /><button type="submit" disabled={loading}>{loading ? 'Thinking…' : <><Send size={15} /> Ask</>}</button></form>
  </section>;
}
