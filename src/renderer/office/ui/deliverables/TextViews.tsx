import { Fragment, memo, useMemo, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { parseCsv, numericColumns } from '@shared/deliverables/csv';
import { highlight, languageOf } from '@shared/deliverables/highlight';
import { parseMarkdown, type Block, type Inline } from '@shared/deliverables/markdown';
import { Icon } from '../../../shared/theme/Icon';

export const CodeBlock = memo(function CodeBlock({
  code,
  language,
  label,
}: {
  code: string;
  language: string | null;
  label?: string;
}) {
  const tokens = useMemo(() => highlight(code, language), [code, language]);
  return (
    <pre className="dv-code" data-lang={languageOf(language ?? '') ?? undefined} aria-label={label}>
      <code>
        {tokens.map((t, i) =>
          t.k === 'plain' ? (
            <Fragment key={i}>{t.s}</Fragment>
          ) : (
            <span key={i} className={`tok tok-${t.k}`}>
              {t.s}
            </span>
          ),
        )}
      </code>
    </pre>
  );
});

// A JSON file, indented when it reads as JSON (a file that does not is shown as it is), and plain
// text as it is.
export function TextView({ text, kind }: { text: string; kind: 'text' | 'json' }) {
  const shown = useMemo(() => {
    if (kind !== 'json') return text;
    if (text.length > 600_000) return text;
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      return text;
    }
  }, [text, kind]);
  return (
    <div className="dv-doc dv-doc-plain">
      <CodeBlock code={shown} language={kind === 'json' ? 'json' : null} label="File contents" />
    </div>
  );
}

function renderInline(parts: readonly Inline[], key = ''): ReactNode[] {
  return parts.map((p, i) => {
    const k = `${key}${i}`;
    switch (p.t) {
      case 'text':
        return <Fragment key={k}>{p.s}</Fragment>;
      case 'code':
        return (
          <code key={k} className="dv-icode">
            {p.s}
          </code>
        );
      case 'strong':
        return <strong key={k}>{renderInline(p.c, `${k}.`)}</strong>;
      case 'em':
        return <em key={k}>{renderInline(p.c, `${k}.`)}</em>;
      case 'del':
        return <del key={k}>{renderInline(p.c, `${k}.`)}</del>;
      case 'link':
        // shown as a link, never followed: nothing in a report can take the window anywhere
        return (
          <span key={k} className="dv-link" title={p.href}>
            {renderInline(p.c, `${k}.`)}
          </span>
        );
      case 'image':
        return (
          <span key={k} className="dv-md-image" title={p.src}>
            {p.alt !== '' ? p.alt : 'Image'}
          </span>
        );
      case 'br':
        return <br key={k} />;
    }
  });
}

function renderBlocks(blocks: readonly Block[], key = ''): ReactNode[] {
  return blocks.map((b, i) => {
    const k = `${key}${i}`;
    switch (b.t) {
      case 'heading': {
        const Tag = `h${b.level}` as 'h1';
        return <Tag key={k}>{renderInline(b.c, k)}</Tag>;
      }
      case 'para':
        return <p key={k}>{renderInline(b.c, k)}</p>;
      case 'code':
        return (
          <CodeBlock
            key={k}
            code={b.s}
            language={b.lang !== '' ? b.lang : null}
            {...(b.lang !== '' ? { label: `${b.lang} code` } : {})}
          />
        );
      case 'quote':
        return <blockquote key={k}>{renderBlocks(b.blocks, `${k}.`)}</blockquote>;
      case 'hr':
        return <hr key={k} />;
      case 'list': {
        const Tag = b.ordered ? 'ol' : 'ul';
        return (
          <Tag
            key={k}
            {...(b.ordered && b.start !== 1 ? { start: b.start } : {})}
            data-tasks={b.items.some((x) => x.task !== null) ? 'true' : undefined}
          >
            {b.items.map((item, n) => (
              <li key={n} data-task={item.task === null ? undefined : item.task ? 'done' : 'open'}>
                {item.task !== null && (
                  <span className="dv-task-box" aria-hidden="true">
                    {item.task ? <Icon icon={Check} size={12} stroke={3} /> : null}
                  </span>
                )}
                <div className="dv-li">{renderBlocks(item.blocks, `${k}.${n}.`)}</div>
              </li>
            ))}
          </Tag>
        );
      }
      case 'table':
        return (
          <div key={k} className="dv-md-table">
            <table>
              <thead>
                <tr>
                  {b.head.map((cell, c) => (
                    <th key={c} style={b.align[c] ? { textAlign: b.align[c] } : undefined}>
                      {renderInline(cell, `${k}h${c}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {b.rows.map((row, r) => (
                  <tr key={r}>
                    {row.map((cell, c) => (
                      <td key={c} style={b.align[c] ? { textAlign: b.align[c] } : undefined}>
                        {renderInline(cell, `${k}r${r}c${c}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
    }
  });
}

export function MarkdownView({ text }: { text: string }) {
  const tree = useMemo(() => parseMarkdown(text), [text]);
  return <article className="dv-doc dv-md">{renderBlocks(tree)}</article>;
}

/** A CSV file as a table */
export function CsvView({ text }: { text: string }) {
  const table = useMemo(() => parseCsv(text), [text]);
  const numbers = useMemo(() => numericColumns(table), [table]);
  if (table.rows.length === 0) return <p className="dv-empty-note">This table has no rows.</p>;
  const [head, ...body] = table.rows;
  const columns = Array.from({ length: table.columns }, (_, i) => i);
  return (
    <div className="dv-csv">
      <div className="dv-csv-scroll">
        <table>
          <thead>
            <tr>
              <th className="dv-csv-n" aria-hidden="true" />
              {columns.map((c) => (
                <th key={c} data-num={numbers[c] ? 'true' : undefined}>
                  {head?.[c] ?? ''}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((row, r) => (
              <tr key={r}>
                <td className="dv-csv-n" aria-hidden="true">
                  {r + 1}
                </td>
                {columns.map((c) => (
                  <td key={c} data-num={numbers[c] ? 'true' : undefined}>
                    {row[c] ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="dv-csv-foot">
        {body.length} {body.length === 1 ? 'row' : 'rows'}, {table.columns}{' '}
        {table.columns === 1 ? 'column' : 'columns'}
        {table.truncated
          ? '. The rest of the file is not shown here: open it to see everything.'
          : ''}
      </p>
    </div>
  );
}
