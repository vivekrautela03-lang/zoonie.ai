"use client";

import React, { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import { Check, Copy } from "lucide-react";

function MarkdownImage({ src, alt }: { src?: string; alt?: string }) {
  const [hidden, setHidden] = useState(false);
  if (!src || hidden) return null;
  return (
    <figure className="my-3.5 overflow-hidden rounded-2xl border border-[#e5e7eb] dark:border-white/12 bg-[#f8f9fc] dark:bg-[#14161c] max-w-lg">
      <a href={src} target="_blank" rel="noopener noreferrer" className="block">
        <img
          src={src}
          alt={alt || "Image"}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setHidden(true)}
          className="max-h-[380px] w-full object-cover"
        />
      </a>
      {alt && (
        <figcaption className="px-3 py-1.5 text-[11px] text-[#5a5f6d] dark:text-[#9ca3af] truncate">
          {alt}
        </figcaption>
      )}
    </figure>
  );
}

function CodeBlock({
  className,
  children,
}: {
  className?: string;
  children?: React.ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const langMatch = /language-([\w-]+)/.exec(className || "");
  const language = langMatch ? langMatch[1] : "text";

  const extractText = (node: React.ReactNode): string => {
    if (typeof node === "string" || typeof node === "number") return String(node);
    if (Array.isArray(node)) return node.map(extractText).join("");
    if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
      return extractText(node.props.children);
    }
    return "";
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(extractText(children));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="my-4 overflow-hidden rounded-2xl border border-black/8 dark:border-white/10 bg-[#171717]">
      <div className="flex items-center justify-between bg-[#212121] px-4 py-2 text-xs text-[#b4b4b4]">
        <span className="font-mono text-[11px] lowercase tracking-wide">{language}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium hover:bg-white/10 hover:text-white transition cursor-pointer"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? "Copied!" : "Copy code"}</span>
        </button>
      </div>
      <pre className="!m-0 !rounded-none !border-0 !bg-transparent overflow-x-auto px-4 py-3.5 text-[13.5px] leading-[1.6] text-[#ececec]">
        <code className={className}>{children}</code>
      </pre>
    </div>
  );
}

export function MarkdownRenderer({ content }: { content: string }) {
  return (
    <div className="zoonie-prose max-w-none break-words text-[15.5px] leading-[1.75] text-[#0d0d0d] dark:text-[#ececec] space-y-3.5">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex, rehypeHighlight]}
        components={{
          pre({ children }) {
            return <>{children}</>;
          },
          code({ className, children, ...props }) {
            const isBlock = Boolean(className) || String(children).includes("\n");
            if (isBlock) {
              return <CodeBlock className={className}>{children}</CodeBlock>;
            }
            return (
              <code
                className="rounded-md bg-[#ececf1] dark:bg-white/10 px-1.5 py-0.5 font-mono text-[0.86em] font-medium text-[#0d0d0d] dark:text-[#f3f4f6]"
                {...props}
              >
                {children}
              </code>
            );
          },
          p({ children }) {
            return <p className="leading-[1.75]">{children}</p>;
          },
          a({ href, children }) {
            return (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-[#5b5ce6] dark:text-[#818cf8] underline decoration-[#5b5ce6]/40 underline-offset-3 hover:decoration-[#5b5ce6]"
              >
                {children}
              </a>
            );
          },
          ul({ children }) {
            return <ul className="list-disc pl-6 space-y-2 marker:text-[#6e6e80]">{children}</ul>;
          },
          ol({ children }) {
            return <ol className="list-decimal pl-6 space-y-2 marker:text-[#6e6e80] marker:font-medium">{children}</ol>;
          },
          li({ children }) {
            return <li className="pl-1 leading-[1.72]">{children}</li>;
          },
          h1({ children }) {
            return <h1 className="text-[22px] font-semibold tracking-tight mt-6 mb-2">{children}</h1>;
          },
          h2({ children }) {
            return <h2 className="text-[19px] font-semibold tracking-tight mt-5 mb-2">{children}</h2>;
          },
          h3({ children }) {
            return <h3 className="text-[16.5px] font-semibold tracking-tight mt-4 mb-1.5">{children}</h3>;
          },
          hr() {
            return <hr className="my-5 border-[#e5e7eb] dark:border-white/10" />;
          },
          strong({ children }) {
            return <strong className="font-semibold text-[#0d0d0d] dark:text-white">{children}</strong>;
          },
          table({ children }) {
            return (
              <div className="my-4 overflow-x-auto rounded-2xl border border-[#e5e7eb] dark:border-white/12">
                <table className="!m-0 w-full border-collapse text-sm">{children}</table>
              </div>
            );
          },
          blockquote({ children }) {
            return (
              <blockquote className="my-3 border-l-[3px] border-[#d1d5db] dark:border-white/25 pl-4 text-[#4b5563] dark:text-[#b4b4b4]">
                {children}
              </blockquote>
            );
          },
          img({ src, alt }) {
            return <MarkdownImage src={typeof src === "string" ? src : undefined} alt={alt} />;
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
