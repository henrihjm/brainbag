import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

/**
 * Rendered preview of a note body (spec: source/preview toggle). Raw HTML is
 * never executed — react-markdown drops it unless a rehype-raw pass is added
 * (it is not), so a note cannot inject live markup into the app.
 */
export function MarkdownPreview({ body }: { body: string }) {
  return (
    <article className="markdown-preview" aria-label="Markdown preview">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{body}</ReactMarkdown>
    </article>
  )
}
