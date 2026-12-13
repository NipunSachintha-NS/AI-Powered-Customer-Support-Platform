import ReactMarkdown, { type Components } from "react-markdown"
import remarkGfm from "remark-gfm"
import { cn } from "cn"

/** react-markdown passes the syntax-tree node as a prop: keep it off the DOM. */
function withoutNode<P extends { node?: unknown }>(props: P): Omit<P, "node"> {
  const rest = { ...props }
  delete rest.node
  return rest
}

/**
 * Styles for each element, since the app doesn't use a typography plugin.
 * react-markdown never renders raw HTML from the text, so article content
 * can't inject scripts or markup.
 */
const components: Components = {
  h1: (props) => (
    <h2 className="mt-8 mb-3 text-2xl font-semibold tracking-tight first:mt-0" {...withoutNode(props)} />
  ),
  h2: (props) => (
    <h2 className="mt-8 mb-3 text-xl font-semibold tracking-tight first:mt-0" {...withoutNode(props)} />
  ),
  h3: (props) => <h3 className="mt-6 mb-2 text-lg font-semibold first:mt-0" {...withoutNode(props)} />,
  h4: (props) => <h4 className="mt-4 mb-2 font-semibold first:mt-0" {...withoutNode(props)} />,
  p: (props) => <p className="my-3 leading-7 first:mt-0 last:mb-0" {...withoutNode(props)} />,
  ul: (props) => <ul className="my-3 ml-6 list-disc space-y-1" {...withoutNode(props)} />,
  ol: (props) => <ol className="my-3 ml-6 list-decimal space-y-1" {...withoutNode(props)} />,
  li: (props) => <li className="leading-7" {...withoutNode(props)} />,
  a: (props) => (
    <a
      className="text-primary font-medium underline underline-offset-4"
      target="_blank"
      rel="noreferrer"
      {...withoutNode(props)}
    />
  ),
  blockquote: (props) => (
    <blockquote className="text-muted-foreground my-4 border-l-2 pl-4 italic" {...withoutNode(props)} />
  ),
  code: ({ className, ...props }) => (
    <code className={cn("bg-muted rounded px-1 py-0.5 font-mono text-sm", className)} {...withoutNode(props)} />
  ),
  pre: (props) => (
    <pre
      className="bg-muted my-4 overflow-x-auto rounded-lg p-4 text-sm [&_code]:bg-transparent [&_code]:p-0"
      {...withoutNode(props)}
    />
  ),
  hr: (props) => <hr className="my-6" {...withoutNode(props)} />,
  table: (props) => (
    <div className="my-4 overflow-x-auto">
      <table className="w-full text-sm" {...withoutNode(props)} />
    </div>
  ),
  th: (props) => <th className="border-b px-3 py-2 text-left font-medium" {...withoutNode(props)} />,
  td: (props) => <td className="border-b px-3 py-2" {...withoutNode(props)} />,
  img: ({ alt, ...props }) => (
    // eslint-disable-next-line @next/next/no-img-element -- article images can come from anywhere
    <img className="my-4 max-w-full rounded-lg border" alt={alt ?? ""} {...withoutNode(props)} />
  ),
}

export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cn("break-words", className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {children}
      </ReactMarkdown>
    </div>
  )
}
