type NotesContent = {kind: 'text' | 'list'; lines: string[]};

const MATERIAL_HEADING = /^Materiais (?:definidos|sugeridos) por ambiente:$/iu;

const escapePattern = (text: string) => text.replace(/[.*+?^\$\{\}()|[\]\\]/g, '\\$&');

function organizeNotes(note: string, environments: string[]) {
  const names = [...new Set(environments.map((name) => name.trim()).filter(Boolean))];
  const namesPattern = names.sort((a, b) => b.length - a.length).map(escapePattern).join('|');
  let text = note
    .replace(/\r\n?/g, '\n')
    .replace(/(^|\s)Área-base por ambiente:[ \t]*[—–]\.(?=\s|$)/giu, '$1')
    .replace(/[ \t]+(?=(?:Critérios|Mão de obra linear por ambiente):)/giu, '\n\n');

  if (namesPattern) {
    const environmentBeforeList = new RegExp(
      '(^|\\s)(' + namesPattern + ')[ \\t]+[—–][ \\t]*(?:[—–][ \\t]*)?(?=•)',
      'giu',
    );
    text = text.replace(environmentBeforeList, '\n\n$2\n');

    const materialLine = new RegExp(
      '(^|\\s)(' + namesPattern + '(?:,[^—–\\n]+)?[ \\t]+[—–][ \\t]+)',
      'giu',
    );
    text = text.split(/\n[ \t]*\n/).map((block) => {
      const heading = block.trim().match(/^Materiais (?:definidos|sugeridos) por ambiente:/iu)?.[0];
      if (!heading) return block;
      const materials = block.trim().slice(heading.length).trim();
      return [heading, materials.replace(materialLine, '\n• $2').trim()].filter(Boolean).join('\n');
    }).join('\n\n');
  }

  return text.trim().split(/\n[ \t]*\n+/).filter(Boolean).map((paragraph) => {
    const lines = paragraph.trim().replace(/[ \t]*•[ \t]*/g, '\n• ').split('\n').map((line) => line.trim()).filter(Boolean);
    const first = lines[0];
    const title = first && (MATERIAL_HEADING.test(first) || names.includes(first)) ? lines.shift() : undefined;
    const content: NotesContent[] = [];

    for (const line of lines) {
      const bullet = line.match(/^(?:•|[-*])[ \t]+(.+)$/u);
      const kind = bullet ? 'list' : 'text';
      const previous = content[content.length - 1];
      const value = bullet ? bullet[1] : line;
      if (previous?.kind === kind) previous.lines.push(value);
      else content.push({kind, lines: [value]});
    }

    return {title, content};
  });
}

export function ProposalNotes({note, environments = []}: {note: string; environments?: string[]}) {
  return (
    <div className="divide-y divide-white/8 text-sm leading-7 text-[#dacbbc] sm:text-base">
      {organizeNotes(note, environments).map(({title, content}, index) => (
        <div key={index} className="space-y-2 py-4 first:pt-0 last:pb-0">
          {title && <h4 className="text-base font-semibold text-[#f7f1ea]">{title}</h4>}
          {content.map(({kind, lines}, blockIndex) => (
            kind === 'list' ? (
              <ul key={blockIndex} className="list-disc space-y-1 pl-5 marker:text-[#c9a46b]">
                {lines.map((line, lineIndex) => <li key={lineIndex} className="break-words pl-1">{line}</li>)}
              </ul>
            ) : (
              <p key={blockIndex} className="whitespace-pre-line break-words">{lines.join('\n')}</p>
            )
          ))}
        </div>
      ))}
    </div>
  );
}
