import path from 'path';
import os from 'os';
import { EventEmitter } from 'events';
import fs from 'fs/promises';
import { exec } from 'child_process';
import util from 'util';
const execPromise = util.promisify(exec);

interface GeminiAdapterConfig {
  targetDir: string;
}

export class GeminiAdapter extends EventEmitter {
  private config: any;
  private client: any = null;
  private initialized = false;
  private coreModule: any;
  private abortController: AbortController | null = null;
  private messageBus: any;
  private yoloMode = false;
  private trustedTools = new Set<string>();
  private includeDirectories: string[] = [];

  constructor(private options: GeminiAdapterConfig = { targetDir: process.cwd() }) {
    super();
  }

  private log(message: string) {
      console.log(message);
      this.emit('log', message);
  }

  setYoloMode(enabled: boolean) {
    this.yoloMode = enabled;
    this.log(`[GeminiAdapter] YOLO mode set to: ${enabled}`);
  }

  async initialize() {
    if (this.initialized) return;

    try {
      const dynamicImport = new Function('specifier', 'return import(specifier)');
      this.coreModule = await dynamicImport('@google/gemini-cli-core');
      
      const { 
        Config, 
        AuthType, 
        DEFAULT_GEMINI_MODEL_AUTO,
        GeminiClient,
        promptIdContext
      } = this.coreModule;

      const sessionId = Math.random().toString(36).substring(7);

      const configParams = {
        sessionId: sessionId,
        targetDir: this.options.targetDir,
        debugMode: true,
        model: DEFAULT_GEMINI_MODEL_AUTO,
        cwd: this.options.targetDir,
        interactive: true,
        noBrowser: false, 
        enableInteractiveShell: false,
        output: { format: 'text' },
        telemetry: { enabled: false },
        coreTools: ['list_directory', 'read_file', 'write_file', 'replace', 'run_shell_command', 'glob'],
        includeDirectories: this.includeDirectories
      };

      const originalStringify = JSON.stringify;
      JSON.stringify = function(value, replacer, space) {
        const cache = new Set();
        const circularReplacer = (key: string, val: any) => {
          if (typeof val === 'object' && val !== null) {
            if (cache.has(val)) return '[Circular]';
            cache.add(val);
          }
          if (typeof replacer === 'function') return replacer(key, val);
          return val;
        };
        try {
           return originalStringify(value, circularReplacer as any, space);
        } catch (e) {
           return originalStringify(value, (key, val) => (typeof val === 'object' && val !== null ? '[Error]' : val), space);
        }
      };

      this.config = new Config(configParams);
      await this.config.initialize();
      this.messageBus = this.config.getMessageBus();

      this.log(`[GeminiAdapter] Initialized Config. TargetDir: ${this.options.targetDir}, CWD: ${process.cwd()}`);

      try {
        await this.config.refreshAuth(AuthType.LOGIN_WITH_GOOGLE);
      } catch (e) {
        this.log("Authentication failed: " + e);
        throw e;
      }

      this.client = new GeminiClient(this.config);
      await this.client.initialize(); 

      const chat = this.client.getChat();
      if (chat) {
          const currentTools = chat.tools; 
          if (currentTools && currentTools.length === 1 && currentTools[0].functionDeclarations && currentTools[0].functionDeclarations.length === 0) {
              chat.setTools([]); 
          }
      }

      this.initialized = true;
      this.log('[GeminiAdapter] Initialized with GeminiClient');
    } catch (error) {
      this.log("Failed to initialize Gemini Adapter: " + error);
      throw error;
    }
  }

  async changeDirectory(newDir: string) {
      this.log(`[GeminiAdapter] Changing directory to: ${newDir}`);
      this.options.targetDir = newDir;
      this.initialized = false;
      this.client = null;
      this.config = null;
      await this.initialize();
  }

  async listWorkspaceDirectories() {
      if (!this.initialized) await this.initialize();
      return this.config.getWorkspaceContext().getDirectories();
  }

  async addWorkspaceDirectory(dir: string) {
      if (!this.initialized) await this.initialize();
      const workspaceContext = this.config.getWorkspaceContext();
      if (!workspaceContext.getDirectories().includes(dir)) {
          workspaceContext.addDirectory(dir);
          if (this.client) await this.client.addDirectoryContext();
      }
      return workspaceContext.getDirectories();
  }

  async removeWorkspaceDirectory(dir: string) {
      if (!this.initialized) await this.initialize();
      const currentDirs = this.config.getWorkspaceContext().getDirectories();
      const newDirs = currentDirs.filter((d: string) => d !== dir);
      this.includeDirectories = newDirs;
      this.initialized = false;
      this.client = null;
      this.config = null;
      await this.initialize();
      return newDirs;
  }

  async saveSession(name: string) {
      if (!this.initialized) return;
      try {
          const { Logger } = this.coreModule;
          const logger = new Logger(this.config.getSessionId(), this.config.storage); 
          await logger.initialize();
          const history = this.client.getChat().getHistory();
          const authType = this.config.getContentGeneratorConfig()?.authType;
          await logger.saveCheckpoint({ history, authType }, name);
          return true;
      } catch (e) {
          this.log('[GeminiAdapter] Save session failed: ' + e);
          throw e;
      }
  }

  async loadSession(name: string) {
      if (!this.initialized) await this.initialize();
      try {
          const { Logger, INITIAL_HISTORY_LENGTH } = this.coreModule;
          const logger = new Logger(this.config.getSessionId(), this.config.storage);
          await logger.initialize();
          const checkpoint = await logger.loadCheckpoint(name);
          this.client.setHistory(checkpoint.history);
          return checkpoint.history.slice(INITIAL_HISTORY_LENGTH).map((item: any) => ({
              role: item.role === 'model' ? 'assistant' : 'user',
              content: item.parts.map((p: any) => p.text || '').join('')
          })).filter((msg: any) => msg.content);
      } catch (e) {
          this.log('[GeminiAdapter] Load session failed: ' + e);
          throw e;
      }
  }
  
  // Model Management
  setModel(model: string) {
      if (this.config) {
          this.config.setModel(model);
          this.log(`[GeminiAdapter] Model set to: ${model}`);
          // Re-initialize client to ensure it picks up the new model context if needed
          // Although GeminiClient might read dynamic config, re-init is safer to reset state
          // Actually, just setting it in config should be enough for next sendMessageStream call
          // which resolves model from config.
          return true;
      }
      return false;
  }

  getModel() {
      return this.config ? this.config.getModel() : 'auto';
  }

  // List Sessions
  async listSessions() {
      if (!this.initialized) await this.initialize();
      try {
          const geminiDir = this.config.storage.getProjectTempDir();
          if (!geminiDir) return [];
          
          const files = await fs.readdir(geminiDir);
          const sessions = [];
          const file_head = 'checkpoint-';
          const file_tail = '.json';

          for (const file of files) {
              if (file.startsWith(file_head) && file.endsWith(file_tail)) {
                  const tagName = file.slice(file_head.length, -file_tail.length);
                  try {
                      const decodedName = decodeURIComponent(tagName);
                      sessions.push(decodedName);
                  } catch (e) {
                      // Fallback if not URI encoded
                      sessions.push(tagName);
                  }
              }
          }
          return sessions;
      } catch (e) {
          this.log('[GeminiAdapter] List sessions failed: ' + e);
          return [];
      }
  }

    async getAllFiles() {

        if (!this.initialized) await this.initialize();

        const dirs = this.config.getWorkspaceContext().getDirectories();

        // Ensure targetDir is first for priority

        const sortedDirs = [this.options.targetDir, ...dirs.filter((d: string) => d !== this.options.targetDir)];

        

        const allFiles: { path: string, display: string }[] = [];

        

        const walk = async (dir: string, rootDir: string, isMain: boolean) => {

            try {

                const entries = await fs.readdir(dir, { withFileTypes: true });

                for (const entry of entries) {

                    const res = path.resolve(dir, entry.name);

                    if (entry.isDirectory()) {

                        if (!['.git', 'node_modules', '.gemini', 'dist', 'build', '.vscode', '.idea'].includes(entry.name)) {

                            await walk(res, rootDir, isMain);

                        }

                    } else {

                        // Logic for display path

                        let display = path.relative(rootDir, res);

                        if (!isMain) {

                            // If not main root, prefix with folder name

                            display = path.join(path.basename(rootDir), display);

                        }

                        // Normalize sep

                        display = display.split(path.sep).join('/');

                        allFiles.push({ path: res, display });

                    }

                }

            } catch (e) {

                // Ignore

            }

        };

  

        await Promise.all(sortedDirs.map((d, i) => walk(d, d, i === 0)));

        return allFiles;

    }

  async runShell(command: string) {
      if (!this.initialized) await this.initialize();
      try {
          const { stdout, stderr } = await execPromise(command, { cwd: this.options.targetDir });
          return { stdout, stderr };
      } catch (e: any) {
          return { stdout: e.stdout || '', stderr: e.stderr || e.message, error: e };
      }
  }

  getAvailableCommands() {
      return [
          { name: '/clear', description: 'Clear the chat history window' },
          { name: '/copy', description: 'Copy the last AI response to clipboard' },
          { name: '/chat list', description: 'List saved sessions' },
          { name: '/chat save', description: 'Save current session' },
          { name: '/chat load', description: 'Load a saved session' },
          { name: '/dir', description: 'Change working directory' },
          { name: '/yolo', description: 'Toggle YOLO mode' },
          { name: '!<cmd>', description: 'Run a shell command' }
      ];
  }

  async sendMessage(message: string, onChunk: (chunk: string) => void): Promise<void> {
    if (!this.initialized) await this.initialize();

    if (this.abortController) this.abortController.abort();
    this.abortController = new AbortController();

    const promptId = `${this.config.getSessionId()}-${Date.now()}`;
    const { GeminiEventType, promptIdContext, executeToolCall, ToolErrorType } = this.coreModule;

    // Process @ commands (inject file content)
    let processedMessage = message;
    const atMatches = message.matchAll(/@([^\s]+)/g);
    for (const match of atMatches) {
        const token = match[0];
        const filePath = match[1];
        
        let content = null;
        let foundPath = null;

        // Try to resolve in all workspace directories
        const dirs = [this.options.targetDir, ...this.config.getWorkspaceContext().getDirectories()];
        
        for (const dir of dirs) {
            const potentialPath = path.resolve(dir, filePath);
            try {
                await fs.access(potentialPath);
                content = await fs.readFile(potentialPath, 'utf8');
                foundPath = potentialPath;
                break; // Found it
            } catch (e) {
                // Not in this dir
            }
        }

        if (content !== null) {
            this.log(`[GeminiAdapter] Injecting content for @${filePath}`);
            const injection = "\n\n--- Start of file: " + filePath + " ---\n```\n" + content + "\n```\n--- End of file: " + filePath + " ---\n\n";
            processedMessage = processedMessage.replace(token, injection);
        } else {
            this.log(`[GeminiAdapter] Warning: Could not resolve file for @${filePath}`);
            onChunk(`\n*[System] Warning: Could not find file ${filePath}*\n`);
        }
    }

    const processLoop = async (requestParts: any[]) => {
        this.log(`[ProcessLoop] Processing parts: ${requestParts.length}`);
        const toolCallRequests: any[] = [];
        try {
            await promptIdContext.run(promptId, async () => {
                const stream = await this.client.sendMessageStream(requestParts, this.abortController!.signal, promptId);

                for await (const event of stream) {
                    switch (event.type) {
                        case GeminiEventType.Content:
                            if (event.value) onChunk(event.value);
                            break;
                        case GeminiEventType.Thought:
                            if (event.value && event.value.thought) onChunk("\n> Thought: " + event.value.thought + "\n\n");
                            break;
                        case GeminiEventType.Error:
                            this.log(`[StreamError] ${event.value.error.message}`);
                            throw new Error(event.value.error.message);
                        case GeminiEventType.ToolCallRequest:
                            this.log(`[ToolCallRequest] Tool: ${event.value.name}`);
                            toolCallRequests.push(event.value);
                            break;
                    }
                }
            });

            if (toolCallRequests.length > 0) {
                this.log(`[ProcessLoop] Found ${toolCallRequests.length} tool requests`);
                const toolResponseParts: any[] = [];
                const completedToolCalls: any[] = [];
                for (const requestInfo of toolCallRequests) {
                    let shouldExecute = true;
                    if (!this.yoloMode && !this.trustedTools.has(requestInfo.name)) {
                        this.log(`[ToolConfirm] Requesting confirmation for ${requestInfo.name}`);
                        const decision = await new Promise<'allow' | 'deny' | 'always'>((resolve) => {
                            this.emit('confirmation-request', { toolName: requestInfo.name, args: requestInfo.args, resolve });
                        });
                        this.log(`[ToolConfirm] Decision: ${decision}`);
                        if (decision === 'deny') {
                            shouldExecute = false;
                            completedToolCalls.push({ request: requestInfo, response: { error: { message: 'User denied.' }, errorType: ToolErrorType.ToolExecutionError }, status: 'error' });
                            toolResponseParts.push({ functionResponse: { name: requestInfo.name, response: { error: 'User denied.' } } });
                            onChunk("\n*Tool execution denied: " + requestInfo.name + "*\n");
                        } else if (decision === 'always') {
                            this.trustedTools.add(requestInfo.name);
                        }
                    }

                    if (shouldExecute) {
                        onChunk("\n*Executing tool: " + requestInfo.name + "*...\n");
                        this.log(`[ExecuteTool] Executing ${requestInfo.name} with args: ${JSON.stringify(requestInfo.args)}`);
                        try {
                            const completedToolCall = await executeToolCall(this.config, requestInfo, this.abortController!.signal);
                            this.log(`[ExecuteTool] Completed. Result: ${JSON.stringify(completedToolCall)}`);
                            
                            // Debug verification for write_file
                            if (requestInfo.name === 'write_file') {
                                try {
                                    const filePath = requestInfo.args.file_path;
                                    const absPath = path.isAbsolute(filePath) ? filePath : path.join(this.options.targetDir, filePath);
                                    await fs.access(absPath);
                                    this.log(`[ExecuteTool] VERIFICATION: File exists at ${absPath}`);
                                } catch (e) {
                                    this.log(`[ExecuteTool] VERIFICATION FAILED: File does NOT exist at ${path.join(this.options.targetDir, requestInfo.args.file_path)}`);
                                }
                            }

                            completedToolCalls.push(completedToolCall);
                            if (completedToolCall.response.responseParts) {
                                toolResponseParts.push(...completedToolCall.response.responseParts);
                            } else {
                                // If no response parts, add a default empty response to ensure loop continues
                                this.log(`[ExecuteTool] No response parts returned for ${requestInfo.name}, using default success.`);
                                toolResponseParts.push({ functionResponse: { name: requestInfo.name, response: { result: 'Success' } } });
                            }
                            if (completedToolCall.response.resultDisplay) {
                                if (typeof completedToolCall.response.resultDisplay === 'object' && 'fileDiff' in completedToolCall.response.resultDisplay) {
                                    const diffPayload = JSON.stringify(completedToolCall.response.resultDisplay);
                                    const encoded = encodeURIComponent(diffPayload);
                                    onChunk(`\n<gemini-diff data="${encoded}"></gemini-diff>\n`);
                                } else if (typeof completedToolCall.response.resultDisplay === 'object') {
                                    onChunk("\n```json\n" + JSON.stringify(completedToolCall.response.resultDisplay, null, 2) + "\n```\n");
                                } else {
                                    onChunk("\n```\n" + completedToolCall.response.resultDisplay + "\n```\n");
                                }
                            } else if (completedToolCall.response.error) {
                                 this.log(`[ExecuteTool] Error response: ${completedToolCall.response.error.message}`);
                                 onChunk("\n*Error: " + completedToolCall.response.error.message + "*\n");
                            }
                        } catch (e: any) {
                            this.log(`[ExecuteTool] Internal Error: ${e.message}`);
                            onChunk("\n*Internal error: " + e.message + "*\n");
                        }
                    }
                }
                const currentModel = this.client.getCurrentSequenceModel() ?? this.config.getModel();
                this.client.getChat().recordCompletedToolCalls(currentModel, completedToolCalls);
                if (toolResponseParts.length > 0) {
                     this.log(`[ProcessLoop] Recursively processing tool responses...`);
                     await processLoop(toolResponseParts);
                } else {
                     this.log(`[ProcessLoop] No tool response parts to process.`);
                }
            }
        } catch (error: any) {
            if (error.name === 'AbortError') return;
            this.log(`[ProcessLoop] Error: ${error.message}`);
            throw error;
        }
    };

    try {
        await processLoop([{ text: processedMessage }]);
    } finally {
        this.abortController = null;
    }
  }

  stop() {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
  }
}