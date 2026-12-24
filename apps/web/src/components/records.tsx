import { useState } from 'react';
import { useAuth, useMe } from '@/lib/auth';
import { downloadFile, useGet, useSend } from '@/lib/data';
import { when } from '@/lib/words';
import { Form, FormButton, Picker } from './form';
import { Act, Button, Go, Load, P, Panel, Who } from './kit';

interface Comment { id: string; parentId: string | null; authorMembershipId: string; authorDisplayName: string; visibility: string; body: string; createdAt: string; updatedAt: string; reactions: Array<{ emoji: string; count: number; mine: boolean }>; files: Array<{ id: string; fileId?: string; originalFilename: string }> }
/** Comments on any record. `type` is the stored record type, for example Risk. */
export function Discussion({ type, id, title = 'Discussion' }: { type: string; id: string; title?: string }) {
  const q = useGet<Comment[]>(`comments?resourceType=${type}&resourceId=${id}`), { staff } = useAuth(), me = useMe(), { run, busy } = useSend(), [body, setBody] = useState(''), [mentions, setMentions] = useState<Array<{ id: string; name: string }>>([]), [replyTo, setReplyTo] = useState<Comment | null>(null);
  const post = async () => { if (!body.trim()) return; if (await run(['POST', 'comments', { resourceType: type, resourceId: id, visibility: 'INTERNAL', body: body.trim(), ...(replyTo ? { parentId: replyTo.id } : {}), ...(mentions.length ? { mentionIds: mentions.map(person => person.id) } : {}) }], 'Comment posted')) { setBody(''); setMentions([]); setReplyTo(null); } };
  const show = (comment: Comment, replies: Comment[], nested = false) => <article key={comment.id} className="col tight" style={{ borderBottom: nested ? 0 : '1px solid var(--line)', padding: nested ? '8px 0 0 20px' : '0 0 14px' }}><Who name={comment.authorDisplayName} sub={`${when(comment.createdAt)}${comment.updatedAt !== comment.createdAt ? ', edited' : ''}`} /><p className="text">{comment.body}</p>
    {comment.files.map(file => <span key={file.id}><Button look="ghost" onClick={() => void downloadFile(file.fileId ?? file.id, file.originalFilename)}>{file.originalFilename}</Button></span>)}
    <div className="row" style={{ gap: 4 }}>{comment.reactions.map(reaction => <Button key={reaction.emoji} look="ghost" aria-label={`${reaction.emoji}, ${reaction.count}`} aria-pressed={reaction.mine} onClick={() => void run(['POST', `comments/${comment.id}/reactions`, { emoji: reaction.emoji }])}>{reaction.emoji} {reaction.count}</Button>)}{comment.reactions.some(reaction => reaction.emoji === '👍') ? null : <Button look="ghost" onClick={() => void run(['POST', `comments/${comment.id}/reactions`, { emoji: '👍' }])}>Agree</Button>}{nested ? null : <Button look="ghost" onClick={() => setReplyTo(comment)}>Reply</Button>}
      {comment.authorMembershipId === me.membershipId ? <><FormButton label="Edit" look="ghost" title="Edit your comment" submit="Save" done="Comment changed" send={values => ['PATCH', `comments/${comment.id}`, values]} fields={[{ name: 'body', label: 'Comment', type: 'area', required: true, value: comment.body, maxLength: 5000 }]} /><FormButton label="Attach a file" look="ghost" submit="Attach" done="File attached" send={values => ['POST', `comments/${comment.id}/files`, values]} fields={[{ name: 'fileId', label: 'File', type: 'file', required: true }]} /></> : null}</div>
    {replies.map(reply => show(reply, [], true))}</article>;
  return <Panel title={title}><Load q={q}>{all => { const top = all.filter(comment => !comment.parentId || !all.some(other => other.id === comment.parentId)); return top.length ? <div className="col">{top.map(comment => show(comment, all.filter(other => other.parentId === comment.id)))}</div> : <P>No comments yet.</P>; }}</Load>
    <form className="col tight" onSubmit={event => { event.preventDefault(); void post(); }}><label className="label" htmlFor={`comment-${id}`}>{replyTo ? `Reply to ${replyTo.authorDisplayName}` : 'Add a comment'}</label><textarea id={`comment-${id}`} className="input" rows={3} maxLength={5000} value={body} onChange={event => setBody(event.target.value)} />
      {staff && body ? <><label className="small" htmlFor={`mention-${id}`}>Tell someone about it{mentions.length ? `: ${mentions.map(person => person.name).join(', ')}` : ''}</label><Picker id={`mention-${id}`} lookup="members" value={null} placeholder="Name of a colleague" onChange={(next, name) => { if (next && !mentions.some(person => person.id === next)) setMentions([...mentions, { id: next, name: name ?? '' }]); }} /></> : null}
      <div className="row"><button type="submit" className="btn sec" disabled={busy || !body.trim()}>Post</button>{replyTo ? <Button look="ghost" onClick={() => setReplyTo(null)}>Cancel reply</Button> : null}</div></form></Panel>;
}
/** Link to every stored version of a record. */
export const HistoryLink = ({ type, id }: { type: string; id: string }) => <Go to={`/history/${type}/${id}`} look="ghost">History</Go>;
export { Act, Form };
