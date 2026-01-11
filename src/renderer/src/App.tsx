import React, { useState, useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { DiffViewer } from './components/DiffViewer';

interface Message {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

interface Command {
  name: string;
  description: string;
}

// Simple Levenshtein distance for fuzzy matching
function levenshtein(a: string, b: string): number {
  const matrix = [];
  for (let i = 0; i <= b.length; i++) matrix[i] = [i];
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1,
          Math.min(matrix[i][j - 1] + 1, matrix[i - 1][j] + 1)
        );
      }
    }
  }
  return matrix[b.length][a.length];
}

export default function App() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [status, setStatus] = useState<'idle' | 'processing'>('idle');
  const [showLogs, setShowLogs] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const [yoloMode, setYoloMode] = useState(false);
  
  // Session State
  const [sessions, setSessions] = useState<string[]>([]);
  const [saveSessionName, setSaveSessionName] = useState('');
  
  // Directory Change Confirmation State
  const [pendingDirChange, setPendingDirChange] = useState<string | null>(null);
  
  // Workspace State
  const [workspaceDirs, setWorkspaceDirs] = useState<string[]>([]);
  
  // Confirmation Modal State
  const [confirmationRequest, setConfirmationRequest] = useState<{ requestId: string, toolName: string, args: any } | null>(null);

  // Diff Viewer State
  const [diffViewerData, setDiffViewerData] = useState<{ diffContent: string, fileName?: string } | null>(null);

  // Command Palette State
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [commands, setCommands] = useState<Command[]>([]);
  const [filteredCommands, setFilteredCommands] = useState<Command[]>([]);
  const [selectedCommandIndex, setSelectedCommandIndex] = useState(0);

  // File Suggestions State (@ command)
  const [showFileSuggestions, setShowFileSuggestions] = useState(false);
  const [allFiles, setAllFiles] = useState<{ path: string, display: string }[]>([]);
  const [filteredFiles, setFilteredFiles] = useState<{ path: string, display: string }[]>([]);
  const [selectedFileIndex, setSelectedFileIndex] = useState(0);
  const [atQuery, setAtQuery] = useState('');

  // Toolbox State
  const [showToolbox, setShowToolbox] = useState(false);
  const [currentModel, setCurrentModel] = useState('auto-gemini-2.5');

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<HTMLDivElement>(null);
  const xtermRef = useRef<Terminal | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  useEffect(() => {
      window.electron.getCommands().then(cmds => setCommands(cmds));
      window.electron.getModel().then(m => setCurrentModel(m));
  }, []);

  useEffect(() => {
    const term = new Terminal({
      cursorBlink: true,
      fontFamily: '"Fira Code", monospace',
      fontSize: 12,
      theme: {
        background: '#0a0a0a',
        foreground: '#9ca3af',
      },
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);

    if (terminalRef.current && showLogs) {
      term.open(terminalRef.current);
      fitAddon.fit();
    }
    xtermRef.current = term;

    return () => term.dispose();
  }, [showLogs]);

  useEffect(() => {
    const cleanupIncoming = window.electron.onData((data) => {
       setMessages(prev => {
           const lastMessage = prev[prev.length - 1];
           if (lastMessage && lastMessage.role === 'assistant') {
               const updated = [...prev];
               updated[updated.length - 1] = { 
                   ...lastMessage, 
                   content: lastMessage.content + data 
               };
               return updated;
           } else {
               return [...prev, { role: 'assistant', content: data }];
           }
       });
    });

    const cleanupLog = window.electron.onLog((data) => {
        setLogs(prev => [...prev, data]);
        if (xtermRef.current) {
            xtermRef.current.write(data.replace(/\n/g, '\r\n'));
        }
    });

    const cleanupStatus = window.electron.onStatus((s) => {
        setStatus(s);
    });
    
    const cleanupConfirmation = window.electron.onToolConfirmRequest((request) => {
        setConfirmationRequest(request);
    });

    return () => {
      cleanupIncoming();
      cleanupLog();
      cleanupStatus();
      cleanupConfirmation();
    };
  }, []);

  const renderMessageContent = (content: string) => {
    // Regex to capture the full tag
    const parts = content.split(/(<gemini-diff data="[^"]+"><\/gemini-diff>)/g);
    return parts.map((part, index) => {
        const match = part.match(/<gemini-diff data="([^"]+)"><\/gemini-diff>/);
        if (match) {
            try {
                const decoded = decodeURIComponent(match[1]);
                const data = JSON.parse(decoded);
                return (
                    <button
                        key={index}
                        onClick={() => setDiffViewerData({ diffContent: data.fileDiff, fileName: data.fileName })}
                        className="my-2 px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-sm font-semibold flex items-center gap-2 transition-colors shadow-md"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h4.586a1 1 0 01.707.293l4.414 4.414a1 1 0 01.293.707V15a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2v-2" />
                        </svg>
                        View Diff ({data.fileName || 'Unknown File'})
                    </button>
                );
            } catch (e) {
                return <span key={index} className="text-red-500 text-xs font-mono bg-red-900/20 px-1 rounded">Error parsing diff data</span>;
            }
        }
        if (!part) return null;
        return <ReactMarkdown key={index}>{part}</ReactMarkdown>;
    });
  };

  const handleInputChange = async (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const value = e.target.value;
      setInputValue(value);

      if (value.startsWith('/')) {
          setShowCommandPalette(true);
          setShowFileSuggestions(false);
          const filter = value.slice(1).toLowerCase();
          const filtered = commands.filter(c => c.name.startsWith('/' + filter));
          setFilteredCommands(filtered);
          setSelectedCommandIndex(0);
          return;
      } 
      
      setShowCommandPalette(false);

      const lastWord = value.split(/\s+/).pop();
      if (lastWord && lastWord.startsWith('@')) {
          const query = lastWord.slice(1);
          setAtQuery(query);
          
          if (!showFileSuggestions) {
              const files = await window.electron.getAllFiles();
              setAllFiles(files);
              setShowFileSuggestions(true);
          }

          if (query) {
              const scored = allFiles.map(item => {
                  const name = item.display.split('/').pop() || item.display;
                  if (item.display.toLowerCase().includes(query.toLowerCase())) {
                      return { item, score: 0 };
                  }
                  const dist = levenshtein(query.toLowerCase(), name.toLowerCase());
                  return { item, score: dist };
              });
              
              const filtered = scored
                  .filter(match => match.score < 5 || item.display.toLowerCase().includes(query.toLowerCase())) 
                  .sort((a, b) => a.score - b.score)
                  .map(match => match.item)
                  .slice(0, 50); 
              
              setFilteredFiles(filtered);
          } else {
              setFilteredFiles(allFiles.slice(0, 50));
          }
          setSelectedFileIndex(0);
      } else {
          setShowFileSuggestions(false);
      }
  };

  const insertFile = (displayPath: string) => {
      const parts = inputValue.split(/\s+/);
      parts.pop(); 
      const newValue = parts.join(' ') + (parts.length > 0 ? ' ' : '') + '@' + displayPath + ' ';
      setInputValue(newValue);
      setShowFileSuggestions(false);
      inputRef.current?.focus();
  };

  const executeCommand = async (commandStr: string) => {
      const parts = commandStr.trim().split(' ');
      const cmd = parts[0];
      const args = parts.slice(1).join(' ');

      switch (cmd) {
          case '/clear':
              setMessages([]);
              break;
          case '/copy':
              handleCopyLast();
              break;
          case '/chat':
              if (args === 'list') {
                  loadSessionsList();
                  setShowToolbox(true); 
              } else if (args.startsWith('save')) {
                  const name = args.split(' ')[1] || `autosave-${Date.now()}`;
                  await window.electron.saveSession(name);
                  setMessages(prev => [...prev, { role: 'system', content: `Session saved as ${name}` }]);
              } else if (args.startsWith('load')) {
                  const name = args.split(' ')[1];
                  if (name) handleLoadSession(name);
              }
              break;
          case '/dir':
              handleSelectDirectory();
              break;
          case '/yolo':
              handleYoloToggle();
              break;
          default:
              setMessages(prev => [...prev, { role: 'system', content: `Unknown command: ${cmd}` }]);
              break;
      }
      setShowCommandPalette(false);
      setInputValue('');
  };

  const handleSend = async () => {
    if (!inputValue.trim() || status === 'processing') return;
    
    const userMsg = inputValue.trim();
    setMessages(prev => [...prev, { role: 'user', content: userMsg }]);
    setInputValue('');
    setShowCommandPalette(false);
    setShowFileSuggestions(false);

    if (userMsg.startsWith('!')) {
        const cmd = userMsg.slice(1).trim();
        const result = await window.electron.runShell(cmd);
        const output = "```bash\n$ " + cmd + "\n" + (result.stdout || '') + "\n" + (result.stderr || '') + "\n```";
        setMessages(prev => [...prev, { 
            role: 'assistant', 
            content: output
        }]);
        return;
    }

    if (userMsg.startsWith('/')) {
        executeCommand(userMsg);
        return;
    }

    window.electron.sendInput(userMsg);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
      if (showCommandPalette) {
          if (e.key === 'ArrowDown') {
              e.preventDefault();
              setSelectedCommandIndex(prev => (prev + 1) % filteredCommands.length);
          } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setSelectedCommandIndex(prev => (prev - 1 + filteredCommands.length) % filteredCommands.length);
          } else if (e.key === 'Enter' || e.key === 'Tab') {
              e.preventDefault();
              if (filteredCommands[selectedCommandIndex]) {
                  setInputValue(filteredCommands[selectedCommandIndex].name + ' ');
                  setShowCommandPalette(false);
                  inputRef.current?.focus();
              }
          } else if (e.key === 'Escape') {
              setShowCommandPalette(false);
          }
      } else if (showFileSuggestions) {
          if (e.key === 'ArrowDown') {
              e.preventDefault();
              setSelectedFileIndex(prev => (prev + 1) % filteredFiles.length);
          } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setSelectedFileIndex(prev => (prev - 1 + filteredFiles.length) % filteredFiles.length);
          } else if (e.key === 'Enter' || e.key === 'Tab') {
              e.preventDefault();
              if (filteredFiles[selectedFileIndex]) {
                  insertFile(filteredFiles[selectedFileIndex].display);
              }
          } else if (e.key === 'Escape') {
              setShowFileSuggestions(false);
          }
      } else if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          handleSend();
      }
  };

  const handleYoloToggle = () => {
      const newState = !yoloMode;
      setYoloMode(newState);
      window.electron.setYoloMode(newState);
      setMessages(prev => [...prev, { role: 'system', content: `YOLO mode ${newState ? 'enabled' : 'disabled'}.` }]);
  };

  const handleConfirmation = (response: 'allow' | 'deny' | 'always') => {
      if (confirmationRequest) {
          window.electron.sendToolConfirmResponse(confirmationRequest.requestId, response);
          setConfirmationRequest(null);
      }
  };

  const handleSelectDirectory = async () => {
      const newDir = await window.electron.selectDirectory();
      if (newDir) {
          if (messages.length > 0) {
              setPendingDirChange(newDir);
          } else {
              await window.electron.changeDirectory(newDir);
              setMessages([]); 
              setMessages([{ role: 'system', content: 'Working directory changed.' }]);
          }
      }
  };

  const confirmDirectoryChange = async (save: boolean) => {
      if (!pendingDirChange) return;
      
      if (save) {
          const name = `autosave-${Date.now()}`;
          await window.electron.saveSession(name);
      }
      
      await window.electron.changeDirectory(pendingDirChange);
      setMessages([]);
      setMessages([{ role: 'system', content: 'Working directory changed.' }]);
      setPendingDirChange(null);
  };

  const loadSessionsList = async () => {
      const list = await window.electron.listSessions();
      setSessions(list);
  };

  const handleSaveSession = async () => {
      if (!saveSessionName.trim()) return;
      await window.electron.saveSession(saveSessionName);
      setSaveSessionName('');
      loadSessionsList(); 
  };

  const handleLoadSession = async (name: string) => {
      if (!name) return;
      const history = await window.electron.loadSession(name);
      if (history) {
          setMessages(history);
          setShowToolbox(false);
      }
  };

  const handleCopyLast = () => {
      const lastMsg = messages.filter(m => m.role === 'assistant').pop();
      if (lastMsg) {
          navigator.clipboard.writeText(lastMsg.content);
          setMessages(prev => [...prev, { role: 'system', content: 'Last response copied to clipboard.' }]);
      }
  };

  const updateWorkspaceList = async () => {
      const dirs = await window.electron.listWorkspace();
      setWorkspaceDirs(dirs);
  };

  const addWorkspaceDir = async () => {
      const newDir = await window.electron.selectDirectory();
      if (newDir) {
          const updated = await window.electron.addWorkspace(newDir);
          setWorkspaceDirs(updated);
      }
  };

  const removeWorkspaceDir = async (path: string) => {
      const updated = await window.electron.removeWorkspace(path);
      setWorkspaceDirs(updated);
  };

  const handleModelChange = (model: string) => {
      setCurrentModel(model);
      window.electron.setModel(model);
  };

  return (
    <div className="flex flex-col h-screen bg-[#171717] text-gray-200">
      {/* Header */}
      <header className="h-14 bg-[#212121] border-b border-white/10 flex items-center justify-between px-6 shrink-0 drag">
        <div className="flex items-center space-x-3">
          <span className="text-lg font-semibold text-white tracking-tight">Gemini CLI</span>
          {status === 'processing' && (
            <div className="flex items-center space-x-2">
              <span className="w-2 h-2 bg-blue-500 rounded-full animate-pulse" />
              <span className="text-xs text-blue-400 font-medium uppercase tracking-wider">Thinking</span>
            </div>
          )}
        </div>

        <div className="flex items-center space-x-6 no-drag">
          <button 
            onClick={() => {
                updateWorkspaceList();
                loadSessionsList();
                setShowToolbox(true);
            }}
            className="flex items-center space-x-2 bg-blue-600/10 hover:bg-blue-600/20 text-blue-400 border border-blue-600/20 px-3 py-1.5 rounded-lg transition-all"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M11.49 3.17c-.38-1.56-2.6-1.56-2.98 0a1.532 1.532 0 01-2.286.948c-1.372-.836-2.942.734-2.106 2.106.54.886.061 2.042-.947 2.287-1.561.379-1.561 2.6 0 2.978a1.532 1.532 0 01.947 2.287c-.836 1.372.734 2.942 2.106 2.106a1.532 1.532 0 012.287.947c.379 1.561 2.6 1.561 2.978 0a1.533 1.533 0 012.287-.947c1.372.836 2.942-.734 2.106-2.106a1.533 1.533 0 01.947-2.287c1.561-.379 1.561-2.6 0-2.978a1.532 1.532 0 01-.947-2.287c.836-1.372-.734-2.942-2.106-2.106a1.532 1.532 0 01-2.287-.947zM10 13a3 3 0 100-6 3 3 0 000 6z" clipRule="evenodd" />
            </svg>
            <span className="text-xs font-bold uppercase tracking-wider">Toolbox</span>
          </button>

          {/* Change Folder Button */}
          <button 
            onClick={handleSelectDirectory}
            className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
            title="Change Working Directory"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
              <path d="M2 6a2 2 0 012-2h5l2 2h5a2 2 0 012 2v6a2 2 0 01-2 2H4a2 2 0 01-2-2V6z" />
            </svg>
          </button>

          {/* YOLO Toggle */}
          <div className="flex items-center space-x-3">
            <span className="text-xs text-gray-400 font-bold uppercase tracking-widest">YOLO</span>
            <button 
              onClick={handleYoloToggle}
              className={`w-11 h-6 rounded-full p-1 transition-all duration-300 ${yoloMode ? 'bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.5)]' : 'bg-[#333]'}`}
            >
              <div className={`w-4 h-4 bg-white rounded-full transition-transform duration-300 ${yoloMode ? 'translate-x-5' : 'translate-x-0'}`} />
            </button>
          </div>

          <button 
            onClick={() => setShowLogs(!showLogs)} 
            className={`p-2 rounded-lg transition-colors ${showLogs ? 'bg-white/10 text-white' : 'text-gray-400 hover:text-white'}`}
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M2 5a2 2 0 012-2h12a2 2 0 012 2v10a2 2 0 01-2 2H4a2 2 0 01-2-2V5zm3.293 1.293a1 1 0 011.414 0l3 3a1 1 0 010 1.414l-3 3a1 1 0 01-1.414-1.414L7.586 10 5.293 7.707a1 1 0 010-1.414zM11 12a1 1 0 100 2h3a1 1 0 100-2h-3z" clipRule="evenodd" />
            </svg>
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col min-h-0 overflow-hidden relative">
        
        {/* Chat History */}
        <div className="flex-1 overflow-y-auto px-4 py-8 space-y-8 custom-scrollbar">
          {messages.length === 0 && (
            <div className="flex flex-col items-center justify-center h-full text-gray-500 space-y-4">
              <div className="w-16 h-16 bg-white/5 rounded-2xl flex items-center justify-center border border-white/10">
                <svg className="w-8 h-8 opacity-20" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm-1-13h2v6h-2zm0 8h2v2h-2z"/></svg>
              </div>
              <p className="text-sm font-medium tracking-wide text-center">Ready to help. Type / for commands or @ to include files.</p>
            </div>
          )}
          {messages.map((msg, i) => (
            <div key={i} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
              <div className={`max-w-[85%] px-5 py-4 rounded-3xl group relative ${ 
                msg.role === 'user' 
                  ? 'bg-blue-600 text-white rounded-br-lg shadow-lg shadow-blue-900/20' 
                  : msg.role === 'system'
                  ? 'bg-gray-800/50 text-gray-400 border border-white/5 rounded-lg italic text-xs'
                  : 'bg-[#2f2f2f] text-gray-100 rounded-bl-lg border border-white/5'
              }`}>
                <div className="prose prose-invert prose-sm max-w-none">
                  {renderMessageContent(msg.content)}
                </div>
                
                {msg.role === 'assistant' && (
                    <button 
                        onClick={() => navigator.clipboard.writeText(msg.content)}
                        className="absolute -bottom-2 -right-2 bg-gray-800 border border-white/10 p-1.5 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity hover:bg-gray-700 shadow-lg"
                        title="Copy Message"
                    >
                        <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
                            <path d="M8 3a1 1 0 011-1h2a1 1 0 110 2H9a1 1 0 01-1-1z" />
                            <path d="M6 3a2 2 0 00-2 2v11a2 2 0 002 2h8a2 2 0 002-2V5a2 2 0 00-2-2 3 3 0 01-3 3H9a3 3 0 01-3-3z" />
                        </svg>
                    </button>
                )}
              </div>
            </div>
          ))}
          <div ref={messagesEndRef} />
        </div>

        {/* Diff Viewer Modal */}
        {diffViewerData && (
          <DiffViewer
            diffContent={diffViewerData.diffContent}
            fileName={diffViewerData.fileName}
            onClose={() => setDiffViewerData(null)}
          />
        )}

        {/* Toolbox Modal */}
        {showToolbox && (
            <div className="absolute inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-6">
                <div className="bg-[#212121] border border-white/10 rounded-3xl shadow-2xl w-full max-w-4xl h-[80vh] flex flex-col overflow-hidden">
                    <div className="flex justify-between items-center p-6 border-b border-white/10">
                        <h3 className="text-2xl font-bold text-white tracking-tight">Toolbox</h3>
                        <button onClick={() => setShowToolbox(false)} className="p-2 rounded-full hover:bg-white/5 text-gray-400 hover:text-white transition-colors">✕</button>
                    </div>
                    
                    <div className="flex-1 overflow-y-auto custom-scrollbar p-6 space-y-8">
                        
                        {/* Model Selection */}
                        <section>
                            <h4 className="text-sm font-bold text-gray-500 uppercase tracking-widest mb-4">Model Selection</h4>
                            <div className="grid grid-cols-2 gap-3">
                                {[
                                    { id: 'auto-gemini-2.5', label: 'Auto (Gemini 2.5)', desc: 'Balanced performance' },
                                    { id: 'auto-gemini-3', label: 'Auto (Gemini 3)', desc: 'Preview features (if enabled)' },
                                    { id: 'gemini-2.0-flash-thinking-exp', label: 'Flash Thinking', desc: 'Fast reasoning model' },
                                    { id: 'gemini-2.0-pro-exp', label: 'Pro Experimental', desc: 'Complex reasoning' }
                                ].map(m => (
                                    <button 
                                        key={m.id}
                                        onClick={() => handleModelChange(m.id)}
                                        className={`p-4 rounded-xl border text-left transition-all ${ 
                                            currentModel === m.id 
                                            ? 'bg-blue-600/20 border-blue-500/50 ring-1 ring-blue-500/50' 
                                            : 'bg-[#1a1a1a] border-white/5 hover:border-white/10'
                                        }`}
                                    >
                                        <div className="font-bold text-white">{m.label}</div>
                                        <div className="text-xs text-gray-500 mt-1">{m.desc}</div>
                                    </button>
                                ))}
                            </div>
                        </section>

                        {/* Workspace */}
                        <section>
                            <div className="flex justify-between items-center mb-4">
                                <h4 className="text-sm font-bold text-gray-500 uppercase tracking-widest">Workspace</h4>
                                <button onClick={addWorkspaceDir} className="text-blue-400 hover:text-blue-300 text-xs font-bold uppercase tracking-wider">+ Add Folder</button>
                            </div>
                            <div className="space-y-2">
                                {workspaceDirs.length === 0 ? (
                                    <p className="text-gray-600 italic text-sm">No additional folders.</p>
                                ) : (
                                    workspaceDirs.map(path => (
                                        <div key={path} className="flex justify-between items-center p-3 bg-[#1a1a1a] rounded-xl border border-white/5">
                                            <span className="text-xs text-gray-400 font-mono truncate">{path}</span>
                                            <button onClick={() => removeWorkspaceDir(path)} className="text-red-400 hover:text-red-300">✕</button>
                                        </div>
                                    ))
                                )}
                            </div>
                        </section>

                        {/* Sessions */}
                        <section>
                            <h4 className="text-sm font-bold text-gray-500 uppercase tracking-widest mb-4">Saved Sessions</h4>
                            <div className="flex space-x-2 mb-4">
                                <input 
                                    type="text" 
                                    placeholder="Save current session as..." 
                                    value={saveSessionName}
                                    onChange={e => setSaveSessionName(e.target.value)}
                                    className="flex-1 bg-[#1a1a1a] rounded-lg px-4 py-2 text-sm text-white border border-white/10 focus:outline-none focus:border-blue-500"
                                />
                                <button onClick={handleSaveSession} className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-lg text-sm font-bold">Save</button>
                            </div>
                            <div className="space-y-2 max-h-48 overflow-y-auto custom-scrollbar">
                                {sessions.map(name => (
                                    <div key={name} className="flex justify-between items-center p-3 bg-[#1a1a1a] rounded-xl border border-white/5 hover:border-white/10 group">
                                        <span className="text-sm text-white font-medium">{name}</span>
                                        <button onClick={() => handleLoadSession(name)} className="text-blue-400 hover:text-blue-300 text-xs font-bold uppercase tracking-wider">Load</button>
                                    </div>
                                ))}
                            </div>
                        </section>

                    </div>
                </div>
            </div>
        )}

        {/* Directory Change Confirmation Modal */}
        {pendingDirChange && (
            <div className="absolute inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-6">
                <div className="bg-[#212121] border border-white/10 rounded-2xl shadow-2xl w-full max-w-md p-6">
                    <h3 className="text-xl font-bold text-white mb-2 text-center">Switch Context?</h3>
                    <p className="text-gray-400 mb-8 text-center text-sm">
                        You have an active chat. Save before switching?
                    </p>
                    <div className="flex flex-col space-y-3">
                        <button onClick={() => confirmDirectoryChange(true)} className="w-full py-3.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-bold">Save & Switch</button>
                        <button onClick={() => confirmDirectoryChange(false)} className="w-full py-3.5 bg-white/5 hover:bg-white/10 text-white border border-white/10 rounded-xl font-semibold">Discard & Switch</button>
                        <button onClick={() => setPendingDirChange(null)} className="w-full py-3 text-gray-500 hover:text-white transition-colors">Cancel</button>
                    </div>
                </div>
            </div>
        )}

        {confirmationRequest && (
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-6">
            <div className="bg-[#212121] border border-white/10 rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden">
              <div className="p-8">
                <h3 className="text-xl font-bold text-white mb-2">Confirm Execution</h3>
                <p className="text-gray-300 text-sm mb-4">
                  Allow <code className="text-blue-400">{confirmationRequest.toolName}</code>?
                </p>
                <div className="bg-black/40 p-4 rounded-xl border border-white/5 mb-6 max-h-48 overflow-auto">
                  <pre className="text-xs text-green-400 font-mono">{JSON.stringify(confirmationRequest.args, null, 2)}</pre>
                </div>
                <div className="flex space-x-3">
                    <button onClick={() => handleConfirmation('allow')} className="flex-1 py-3 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-bold">Allow Once</button>
                    <button onClick={() => handleConfirmation('deny')} className="flex-1 py-3 bg-white/5 hover:bg-white/10 text-white border border-white/10 rounded-xl font-bold">Deny</button>
                </div>
                <button onClick={() => handleConfirmation('always')} className="w-full mt-3 py-2 text-xs text-red-400 hover:text-red-300 uppercase tracking-widest font-bold">Trust Tool</button>
              </div>
            </div>
          </div>
        )}

        {/* Logs Drawer */}
        {showLogs && (
          <div className="h-64 bg-[#0a0a0a] border-t border-white/10 relative shadow-2xl">
            <div ref={terminalRef} className="absolute inset-0 p-2" />
          </div>
        )}
      </main>

      {/* Input Area */}
      <footer className="p-6 bg-[#171717]">
        {/* Command Palette */}
        {showCommandPalette && (
            <div className="absolute bottom-24 left-6 right-6 bg-[#212121] border border-white/10 rounded-2xl shadow-2xl overflow-hidden max-h-72 overflow-y-auto z-50 animate-in slide-in-from-bottom-4 duration-200 backdrop-blur-xl">
                {filteredCommands.map((cmd, index) => (
                    <div 
                        key={cmd.name}
                        className={`px-6 py-4 cursor-pointer flex justify-between items-center ${index === selectedCommandIndex ? 'bg-blue-600 text-white' : 'text-gray-300 hover:bg-white/5'}`}
                        onClick={() => {
                            setInputValue(cmd.name + ' ');
                            setShowCommandPalette(false);
                            inputRef.current?.focus();
                        }}
                    >
                        <span className="font-bold font-mono">{cmd.name}</span>
                        <span className="text-xs uppercase font-bold tracking-widest opacity-60">{cmd.description}</span>
                    </div>
                ))}
            </div>
        )}

        {/* File Suggestions */}
        {showFileSuggestions && (
            <div className="absolute bottom-24 left-6 right-6 bg-[#212121] border border-white/10 rounded-2xl shadow-2xl overflow-hidden max-h-72 overflow-y-auto z-50 animate-in slide-in-from-bottom-4 duration-200 backdrop-blur-xl">
                {filteredFiles.map((file, index) => (
                    <div 
                        key={file.path}
                        className={`px-6 py-3 cursor-pointer flex items-center ${index === selectedFileIndex ? 'bg-blue-600/20 text-white' : 'text-gray-300 hover:bg-white/5'}`}
                        onClick={() => insertFile(file.display)}
                    >
                        <span className="font-mono text-xs truncate dir-rtl">{file.display}</span>
                    </div>
                ))}
            </div>
        )}

        <div className="max-w-4xl mx-auto relative group">
          <textarea
            ref={inputRef}
            value={inputValue}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            placeholder="Message Gemini or type / for commands..."
            className="w-full bg-[#2f2f2f] text-white rounded-[2rem] px-8 py-5 pr-16 focus:outline-none focus:ring-4 focus:ring-blue-500/20 transition-all resize-none border border-white/5 hover:border-white/10 min-h-[64px] max-h-48 custom-scrollbar font-mono text-[15px] leading-relaxed"
            rows={1}
          />
          <button 
            onClick={handleSend}
            disabled={status === 'processing' || !inputValue.trim()}
            className="absolute right-4 top-1/2 -translate-y-1/2 p-3 rounded-2xl text-blue-500 bg-blue-500/10 hover:bg-blue-500 hover:text-white transition-all"
          >
            <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 7z" /></svg>
          </button>
        </div>
      </footer>
    </div>
  );
}