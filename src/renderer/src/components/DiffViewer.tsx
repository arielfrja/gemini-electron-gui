import React, { useMemo, useState } from 'react';
import { X, Columns, List } from 'lucide-react';

interface DiffLine {
  type: 'add' | 'del' | 'context' | 'hunk' | 'other';
  oldLine?: number;
  newLine?: number;
  content: string;
}

function parseDiffWithLineNumbers(diffContent: string): DiffLine[] {
  const lines = diffContent.split('\n');
  const result: DiffLine[] = [];
  let currentOldLine = 0;
  let currentNewLine = 0;
  let inHunk = false;
  const hunkHeaderRegex = /^@@ -(\d+),?\d* \+(\d+),?\d* @@/;

  for (const line of lines) {
    const hunkMatch = line.match(hunkHeaderRegex);
    if (hunkMatch) {
      currentOldLine = parseInt(hunkMatch[1], 10);
      currentNewLine = parseInt(hunkMatch[2], 10);
      inHunk = true;
      result.push({ type: 'hunk', content: line });
      currentOldLine--;
      currentNewLine--;
      continue;
    }
    if (!inHunk) {
      if (line.startsWith('--- ') || line.startsWith('+++ ')) {
        continue;
      }
      continue;
    }
    if (line.startsWith('+')) {
      currentNewLine++;
      result.push({
        type: 'add',
        newLine: currentNewLine,
        content: line.substring(1),
      });
    } else if (line.startsWith('-')) {
      currentOldLine++;
      result.push({
        type: 'del',
        oldLine: currentOldLine,
        content: line.substring(1),
      });
    } else if (line.startsWith(' ')) {
      currentOldLine++;
      currentNewLine++;
      result.push({
        type: 'context',
        oldLine: currentOldLine,
        newLine: currentNewLine,
        content: line.substring(1),
      });
    } else if (line.startsWith('\\')) {
      result.push({ type: 'other', content: line });
    }
  }
  return result;
}

interface DiffViewerProps {
  diffContent: string;
  fileName?: string;
  onClose: () => void;
}

export const DiffViewer: React.FC<DiffViewerProps> = ({ diffContent, fileName, onClose }) => {
  const [mode, setMode] = useState<'inline' | 'split'>('inline');
  
  const lines = useMemo(() => parseDiffWithLineNumbers(diffContent), [diffContent]);

  return (
    <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
      <div className="bg-[#1e1e1e] w-full max-w-5xl h-[80vh] rounded-lg flex flex-col shadow-2xl border border-gray-700">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-gray-700 bg-[#252526]">
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-semibold text-gray-200">
              {fileName || 'Diff View'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex bg-gray-800 rounded p-1 mr-4">
              <button
                onClick={() => setMode('inline')}
                className={`p-1.5 rounded flex items-center gap-1 text-xs ${mode === 'inline' ? 'bg-blue-600 text-white' : 'text-gray-400 hover:text-white'}`}
                title="Inline View"
              >
                <List size={14} /> Inline
              </button>
              <button
                onClick={() => setMode('split')}
                className={`p-1.5 rounded flex items-center gap-1 text-xs ${mode === 'split' ? 'bg-blue-600 text-white' : 'text-gray-400 hover:text-white'}`}
                title="Split View"
              >
                <Columns size={14} /> Split
              </button>
            </div>
            <button onClick={onClose} className="text-gray-400 hover:text-white">
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-auto bg-[#1e1e1e] font-mono text-xs text-gray-300">
          {mode === 'inline' ? (
            <div className="w-full">
              {lines.map((line, idx) => (
                <div key={idx} className={`flex ${getBgColor(line.type)}`}>
                   <div className="w-12 flex-shrink-0 text-right pr-2 select-none text-gray-500 border-r border-gray-700 bg-[#252526]">
                      {line.type === 'del' || line.type === 'context' ? line.oldLine : ''}
                   </div>
                   <div className="w-12 flex-shrink-0 text-right pr-2 select-none text-gray-500 border-r border-gray-700 bg-[#252526]">
                      {line.type === 'add' || line.type === 'context' ? line.newLine : ''}
                   </div>
                   <div className="flex-1 pl-2 whitespace-pre-wrap break-all">
                     <span className="select-none inline-block w-4 text-center opacity-50">
                        {line.type === 'add' ? '+' : line.type === 'del' ? '-' : ''}
                     </span>
                     {line.content}
                   </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="w-full">
               {/* Split View Implementation */}
               {renderSplitView(lines)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

function getBgColor(type: string) {
    switch (type) {
        case 'add': return 'bg-green-900/30 text-green-100';
        case 'del': return 'bg-red-900/30 text-red-100';
        case 'hunk': return 'bg-blue-900/30 text-blue-200 border-y border-blue-900/50';
        default: return '';
    }
}

function renderSplitView(lines: DiffLine[]) {
    // We need to pair lines. 
    // This is a naive implementation: it just renders rows. 
    // A true split view aligns deletions on left and additions on right.
    
    // We'll iterate and build rows.
    const rows: React.ReactNode[] = [];
    
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        
        if (line.type === 'hunk') {
             rows.push(
                 <div key={i} className="flex bg-blue-900/30 text-blue-200 border-y border-blue-900/50">
                    <div className="w-full p-1 text-center">{line.content}</div>
                 </div>
             );
             continue;
        }

        if (line.type === 'context') {
             rows.push(
                <div key={i} className="flex border-b border-gray-800/50">
                    <div className="w-1/2 flex border-r border-gray-800">
                        <div className="w-10 text-right pr-2 text-gray-600 bg-[#252526] select-none">{line.oldLine}</div>
                        <div className="flex-1 pl-2 whitespace-pre-wrap break-all">{line.content}</div>
                    </div>
                    <div className="w-1/2 flex">
                        <div className="w-10 text-right pr-2 text-gray-600 bg-[#252526] select-none">{line.newLine}</div>
                        <div className="flex-1 pl-2 whitespace-pre-wrap break-all">{line.content}</div>
                    </div>
                </div>
             );
        } else if (line.type === 'del') {
            // Check if next is add (replacement) to put them on same row?
            // For simple diff view, we can just put del on left, empty on right.
            rows.push(
                <div key={i} className="flex border-b border-gray-800/50 bg-red-900/10">
                    <div className="w-1/2 flex border-r border-gray-800 bg-red-900/20">
                        <div className="w-10 text-right pr-2 text-gray-600 bg-[#252526] select-none">{line.oldLine}</div>
                        <div className="flex-1 pl-2 whitespace-pre-wrap break-all text-red-100">{line.content}</div>
                    </div>
                    <div className="w-1/2 flex bg-[#1e1e1e]">
                        <div className="w-10 text-right pr-2 text-gray-600 bg-[#252526] select-none"></div>
                        <div className="flex-1 pl-2"></div>
                    </div>
                </div>
            );
        } else if (line.type === 'add') {
             rows.push(
                <div key={i} className="flex border-b border-gray-800/50 bg-green-900/10">
                    <div className="w-1/2 flex border-r border-gray-800 bg-[#1e1e1e]">
                        <div className="w-10 text-right pr-2 text-gray-600 bg-[#252526] select-none"></div>
                        <div className="flex-1 pl-2"></div>
                    </div>
                    <div className="w-1/2 flex bg-green-900/20">
                        <div className="w-10 text-right pr-2 text-gray-600 bg-[#252526] select-none">{line.newLine}</div>
                        <div className="flex-1 pl-2 whitespace-pre-wrap break-all text-green-100">{line.content}</div>
                    </div>
                </div>
            );
        }
    }
    
    return rows;
}
