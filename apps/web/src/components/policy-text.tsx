import { Fragment, type ReactNode } from 'react';
export interface DocNode { type: string; attrs?: Record<string, unknown>; text?: string; marks?: Array<{ type: string; attrs?: Record<string, unknown> }>; content?: DocNode[] }
const safeLink = (href: unknown) => typeof href === 'string' && /^(https?:|mailto:|\/)/i.test(href) ? href : undefined;
function marked(node: DocNode): ReactNode {
  return (node.marks ?? []).reduce<ReactNode>((inside, mark) => mark.type === 'bold' ? <strong>{inside}</strong> : mark.type === 'italic' ? <em>{inside}</em> : mark.type === 'strike' ? <s>{inside}</s> : mark.type === 'code' ? <code>{inside}</code> : mark.type === 'link' ? <a href={safeLink(mark.attrs?.href)} rel="noreferrer" target="_blank">{inside}</a> : inside, node.text ?? '');
}
function show(node: DocNode, key: number): ReactNode {
  const inside = node.content?.map(show);
  switch (node.type) {
    case 'text': return <Fragment key={key}>{marked(node)}</Fragment>;
    case 'heading': { const Tag = node.attrs?.level === 1 || node.attrs?.level === 2 ? 'h2' : 'h3'; return <Tag key={key}>{inside}</Tag>; }
    case 'bulletList': return <ul key={key}>{inside}</ul>;
    case 'orderedList': return <ol key={key} start={typeof node.attrs?.start === 'number' ? node.attrs.start : undefined}>{inside}</ol>;
    case 'listItem': return <li key={key}>{inside}</li>;
    case 'blockquote': return <blockquote key={key}>{inside}</blockquote>;
    case 'codeBlock': return <pre key={key}><code>{inside}</code></pre>;
    case 'horizontalRule': return <hr key={key} />;
    case 'hardBreak': return <br key={key} />;
    default: return <p key={key}>{inside}</p>;
  }
}
/** Shows stored policy text. It builds elements itself, so stored text can never add markup. */
export const PolicyText = ({ doc }: { doc: DocNode | null | undefined }) => <div className="prose">{doc?.content?.map(show)}</div>;
export const plainText = (node: DocNode): string => (node.text ?? '') + (node.content ?? []).map(plainText).join('');
export const paragraphs = (text: string): DocNode => ({ type: 'doc', content: text.split(/\n+/).map(line => line.trim()).filter(Boolean).map(line => ({ type: 'paragraph', content: [{ type: 'text', text: line }] })) });
