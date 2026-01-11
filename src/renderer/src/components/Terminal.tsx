import { useEffect, useRef } from 'react';
import { Terminal as XTerm } from 'xterm';
import { FitAddon } from 'xterm-addon-fit';
import 'xterm/css/xterm.css';

interface TerminalProps {
  className?: string;
}

export function Terminal({ className }: TerminalProps) {
  const terminalRef = useRef<HTMLDivElement>(null);
  const xtermRef = useRef<XTerm | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);

  useEffect(() => {
    if (!terminalRef.current) return;

    // Initialize xterm.js
    const term = new XTerm({
      cursorBlink: true,
      fontFamily: 'Menlo, Monaco, "Courier New", monospace',
      fontSize: 14,
      theme: {
        background: '#1e1e1e',
        foreground: '#ffffff',
        cursor: '#4285F4', // Google Blue cursor
        selectionBackground: 'rgba(66, 133, 244, 0.3)',
      },
      allowProposedApi: true,
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    
    term.open(terminalRef.current);
    fitAddon.fit();
    
    xtermRef.current = term;
    fitAddonRef.current = fitAddon;

    // Handle Input (User types -> Send to Backend)
    term.onData((data) => {
      window.electron.sendInput(data);
    });

    // Handle Output (Backend sends data -> Write to Terminal)
    const cleanup = window.electron.onData((data) => {
      term.write(data);
    });

    // Resize observer to auto-fit
    const resizeObserver = new ResizeObserver(() => {
      try {
        fitAddon.fit();
        window.electron.resize(term.cols, term.rows);
      } catch (e) {
        console.error("Resize error", e);
      }
    });
    
    resizeObserver.observe(terminalRef.current);

    // Initial resize sync
    setTimeout(() => {
       fitAddon.fit();
       window.electron.resize(term.cols, term.rows);
    }, 100);

    return () => {
      cleanup();
      resizeObserver.disconnect();
      term.dispose();
    };
  }, []);

  return (
    <div 
      ref={terminalRef} 
      className={`h-full w-full overflow-hidden rounded-lg shadow-inner bg-[#1e1e1e] p-2 ${className}`}
    />
  );
}
