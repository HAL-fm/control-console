/**
 * Bring Your Own Agent (BYOA) & In-Console Tool Dispatch Engine.
 * Supports Remote Device GPU (Ollama, vLLM, LMStudio, llama.cpp via OpenAI HTTP/SSE)
 * and Local On-Device WebGPU via @mlc-ai/web-llm.
 * Integrates with Cactus Labs Needle 3 intent classification pattern
 * to evaluate Matrix messages and execute live in-console tools.
 */

import { domFS } from './dom-fs';
import { wasmCompiler } from './wasm-compiler';
import { ledger } from './provenance-ledger';
import { matrixBridge, MatrixMessage } from './matrix-client';
import { tabManager } from './tab-manager';

export type AgentBackendType = 'remote-gpu' | 'local-webgpu';

export interface ByoAgentConfig {
  enabled: boolean;
  name: string;
  avatarEmoji: string;
  backend: AgentBackendType;
  // Remote Device GPU Configuration (LAN / Homelab / Remote Rig)
  remoteBaseUrl: string; // e.g. "http://localhost:11434/v1" or "http://192.168.1.100:11434/v1"
  remoteApiKey: string;
  remoteModel: string;   // e.g. "qwen2.5-coder:7b", "llama3.2", "mistral"
  // Local WebGPU Configuration (@mlc-ai/web-llm)
  localModel: string;    // e.g. "Qwen2.5-0.5B-Instruct-q4f16_1-MLC" or "SmolLM2-135M-Instruct-q0f16-MLC"
  // Matrix Room Associations (User's real joined rooms/DMs)
  associatedRoomIds: string[];
  triggerMode: 'all' | 'mention'; // 'all' or 'mention'
  mentionPrefix: string;          // e.g. "@agent" or "!agent"
  // In-Console Integrations Permissions
  tools: {
    domFs: boolean;
    wasm: boolean;
    terminal: boolean;
    ledger: boolean;
    browser: boolean;
  };
  systemPrompt: string;
}

export interface ToolCallPayload {
  tool: string;
  arguments: Record<string, any>;
}

const STORAGE_KEY_AGENT_CONFIG = 'mesh_byo_agent_config_v1';

export const DEFAULT_BYO_AGENT_CONFIG: ByoAgentConfig = {
  enabled: true,
  name: 'Mesh In-Console Co-Pilot',
  avatarEmoji: '⚡',
  backend: 'remote-gpu',
  remoteBaseUrl: 'http://localhost:11434/v1',
  remoteApiKey: '',
  remoteModel: 'qwen2.5-coder:7b',
  localModel: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC',
  associatedRoomIds: [],
  triggerMode: 'all',
  mentionPrefix: '@agent',
  tools: {
    domFs: true,
    wasm: true,
    terminal: true,
    ledger: true,
    browser: true,
  },
  systemPrompt: `You are the Sovereign Mesh In-Console Co-Pilot.
You have native access to in-console browser tools.
When the user requests an action, analyze their intent using Cactus Labs Needle 3 grammar.
If a live console tool action is requested, emit a single JSON object with this exact shape:
\`\`\`json
{
  "action": "tool_call",
  "tool": "domfs_list" | "domfs_read" | "domfs_write" | "domfs_inject_script" | "wasm_run" | "terminal_exec" | "ledger_recent" | "browser_navigate",
  "args": { ... }
}
\`\`\`
Use "domfs_inject_script" when you need to run live-action JavaScript, create animated widgets, or mutate the active viewport in real time.
If no tool action is needed, reply with helpful conversational markdown.`,
};

class ByoAgentService {
  private config: ByoAgentConfig = { ...DEFAULT_BYO_AGENT_CONFIG };
  private mlcEngine: any = null;
  private isInitializingMlc = false;
  private mlcProgress = '';
  private isProcessing = false;
  private unsubscribeMatrix: (() => void) | null = null;
  private listeners: Array<() => void> = [];

  constructor() {
    this.loadConfig();
    this.setupMatrixListener();
  }

  public getConfig(): ByoAgentConfig {
    return { ...this.config };
  }

  public updateConfig(newConfig: Partial<ByoAgentConfig>): void {
    this.config = { ...this.config, ...newConfig };
    this.saveConfig();
    this.notify();
  }

  public getMlcProgress(): string {
    return this.mlcProgress;
  }

  public isBusy(): boolean {
    return this.isProcessing || this.isInitializingMlc;
  }

  public subscribe(cb: () => void): () => void {
    this.listeners.push(cb);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== cb);
    };
  }

  private notify(): void {
    for (const l of this.listeners) l();
  }

  /**
   * Tests remote device GPU connection by querying /v1/models
   */
  public async testRemoteEndpoint(
    baseUrl = this.config.remoteBaseUrl,
    apiKey = this.config.remoteApiKey
  ): Promise<{ ok: boolean; models: string[]; message: string }> {
    try {
      const cleanUrl = baseUrl.replace(/\/+$/, '');
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (apiKey) {
        headers['Authorization'] = `Bearer ${apiKey}`;
      }

      const res = await fetch(`${cleanUrl}/models`, {
        method: 'GET',
        headers,
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      }

      const data = await res.json();
      const models: string[] = [];
      if (Array.isArray(data.data)) {
        for (const m of data.data) {
          if (m && m.id) models.push(m.id);
        }
      } else if (Array.isArray(data.models)) {
        for (const m of data.models) {
          if (m && m.name) models.push(m.name);
          else if (typeof m === 'string') models.push(m);
        }
      }

      return {
        ok: true,
        models,
        message: `✓ Connected to Remote GPU (${models.length} model${models.length === 1 ? '' : 's'} discovered).`,
      };
    } catch (err: any) {
      return {
        ok: false,
        models: [],
        message: `Remote GPU connection failed: ${err.message || String(err)}`,
      };
    }
  }

  /**
   * Initializes Local WebGPU engine on-demand via @mlc-ai/web-llm
   */
  public async initLocalWebGpu(modelName = this.config.localModel): Promise<void> {
    if (this.mlcEngine) return;
    if (this.isInitializingMlc) return;

    if (!('gpu' in navigator)) {
      throw new Error('WebGPU is not supported by your current browser environment. Use Remote GPU mode.');
    }

    this.isInitializingMlc = true;
    this.mlcProgress = 'Initializing WebGPU context...';
    this.notify();

    try {
      const webllm = await import('@mlc-ai/web-llm');
      this.mlcEngine = await webllm.CreateMLCEngine(modelName, {
        initProgressCallback: (report) => {
          this.mlcProgress = report.text;
          this.notify();
        },
      });
      this.mlcProgress = `✓ WebGPU model loaded: ${modelName}`;
    } catch (err: any) {
      this.mlcEngine = null;
      this.mlcProgress = `WebGPU init failed: ${err.message || String(err)}`;
      throw err;
    } finally {
      this.isInitializingMlc = false;
      this.notify();
    }
  }

  /**
   * Evaluates message with Needle 3 intent classification
   */
  public async processUserMessage(
    userMessage: string,
    roomId: string,
    threadRootId?: string
  ): Promise<string> {
    if (!this.config.enabled) return '';
    if (this.isProcessing) return '';

    this.isProcessing = true;
    this.notify();

    try {
      // 1. Build tool schema definitions
      const availableTools = this.getToolsSchema();

      const messages = [
        {
          role: 'system',
          content: `${this.config.systemPrompt}\n\nAvailable in-console tools:\n${JSON.stringify(availableTools, null, 2)}`,
        },
        {
          role: 'user',
          content: userMessage,
        },
      ];

      let rawResponse = '';

      if (this.config.backend === 'remote-gpu') {
        rawResponse = await this.callRemoteGpu(messages);
      } else {
        rawResponse = await this.callLocalWebGpu(messages);
      }

      // 2. Needle 3 Intent Parsing: check for JSON tool call
      const toolCall = this.parseNeedleToolCall(rawResponse);

      if (toolCall) {
        // Execute in-console tool
        const toolResult = await this.dispatchConsoleTool(toolCall.tool, toolCall.arguments);

        // Format execution result into markdown
        const formattedMarkdown = `### ${this.config.avatarEmoji} ${this.config.name}
*Executed in-console integration:* \`${toolCall.tool}\`

${toolResult}
`;
        // Post response to Matrix room
        await matrixBridge.sendMessage(formattedMarkdown, threadRootId, roomId);
        return formattedMarkdown;
      } else {
        // Conversational response
        const formattedMarkdown = `**${this.config.avatarEmoji} ${this.config.name}:**\n\n${rawResponse.trim()}`;
        await matrixBridge.sendMessage(formattedMarkdown, threadRootId, roomId);
        return formattedMarkdown;
      }
    } catch (err: any) {
      const errMsg = `⚠️ **Agent Execution Error:** ${err.message || String(err)}`;
      await matrixBridge.sendMessage(errMsg, threadRootId, roomId);
      return errMsg;
    } finally {
      this.isProcessing = false;
      this.notify();
    }
  }

  /**
   * Remote GPU execution via OpenAI-compatible /v1/chat/completions
   */
  private async callRemoteGpu(messages: Array<{ role: string; content: string }>): Promise<string> {
    const cleanUrl = this.config.remoteBaseUrl.replace(/\/+$/, '');
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.config.remoteApiKey) {
      headers['Authorization'] = `Bearer ${this.config.remoteApiKey}`;
    }

    const payload = {
      model: this.config.remoteModel,
      messages,
      temperature: 0.2,
      max_tokens: 1024,
    };

    const res = await fetch(`${cleanUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Remote GPU error ${res.status}: ${body || res.statusText}`);
    }

    const data = await res.json();
    return data.choices?.[0]?.message?.content || '';
  }

  /**
   * Local WebGPU execution via @mlc-ai/web-llm
   */
  private async callLocalWebGpu(messages: Array<{ role: string; content: string }>): Promise<string> {
    if (!this.mlcEngine) {
      await this.initLocalWebGpu();
    }
    const reply = await this.mlcEngine.chat.completions.create({
      messages,
      temperature: 0.2,
      max_tokens: 1024,
    });
    return reply.choices[0]?.message?.content || '';
  }

  /**
   * Parses Needle 3 JSON grammar tool call from model response
   */
  private parseNeedleToolCall(text: string): ToolCallPayload | null {
    // 1. Check for fenced code block containing json
    const jsonMatch = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    const candidate = jsonMatch ? jsonMatch[1] : text;

    try {
      const parsed = JSON.parse(candidate);
      if (parsed && (parsed.action === 'tool_call' || parsed.tool)) {
        return {
          tool: parsed.tool,
          arguments: parsed.args || parsed.arguments || {},
        };
      }
    } catch {}

    // 2. Direct regex search for {"action": "tool_call", ...}
    const directMatch = text.match(/\{[\s\S]*?"action"\s*:\s*"tool_call"[\s\S]*?\}/);
    if (directMatch) {
      try {
        const parsed = JSON.parse(directMatch[0]);
        return {
          tool: parsed.tool,
          arguments: parsed.args || parsed.arguments || {},
        };
      } catch {}
    }

    return null;
  }

  /**
   * Dispatches live in-console tool actions
   */
  private async dispatchConsoleTool(tool: string, args: Record<string, any>): Promise<string> {
    // Record to Provenance Ledger
    ledger.record({
      type: 'org.halfm.agent.tool_dispatch',
      resource: `mesh://console/${tool}`,
      action: 'execute_tool',
      participant: 'agent',
      participantId: this.config.name,
      consentBasis: 'delegated_policy',
      metadata: { tool, args },
    });

    switch (tool) {
      case 'domfs_list': {
        if (!this.config.tools.domFs) throw new Error('DOM-FS integration disabled in agent permissions');
        const path = args.path || domFS.getCurrentPath();
        const listing = domFS.listDirectory(path);
        return `**DOM-FS Path:** \`${listing.currentPath}\`

**Directories (Elements):**
${listing.directories.map((d) => `- 📁 \`${d.name}\` (<${d.tag}>, id="${d.id}")`).join('\n') || '*(No child elements)*'}

**Virtual Files:**
${listing.files.map((f) => `- 📄 \`${f.name}\` (${f.description})`).join('\n')}
`;
      }

      case 'domfs_read': {
        if (!this.config.tools.domFs) throw new Error('DOM-FS integration disabled in agent permissions');
        const path = args.path || domFS.getCurrentPath();
        const filename = args.filename || 'tag.meta';
        const content = domFS.readFile(path, filename);
        const ext = filename.split('.').pop() || 'text';
        return `**Read DOM-FS File:** \`${path}/${filename}\`

\`\`\`${ext}
${content.length > 1500 ? content.slice(0, 1500) + '\n... [truncated]' : content}
\`\`\`
`;
      }

      case 'domfs_write': {
        if (!this.config.tools.domFs) throw new Error('DOM-FS integration disabled in agent permissions');
        const path = args.path;
        const filename = args.filename;
        const content = args.content;
        if (!path || !filename || content === undefined) {
          throw new Error('Missing path, filename, or content for domfs_write');
        }
        domFS.writeFile(path, filename, content);
        return `✓ **DOM-FS Modified Successfully:**
Target: \`${path}/${filename}\`
New Content Length: ${content.length} characters.`;
      }

      case 'domfs_inject_script': {
        if (!this.config.tools.domFs) throw new Error('DOM-FS integration disabled in agent permissions');
        const scriptCode = args.script;
        if (!scriptCode) throw new Error('Missing script content for domfs_inject_script');
        const scriptId = args.script_id || `needle3-live-${Date.now()}`;
        const res = domFS.injectLiveScript(scriptCode, scriptId);
        return `✓ **DOM-FS Live Action Script Injected & Executed:**
- **Script ID:** \`#${res.scriptId}\`
- **Payload Size:** \`${scriptCode.length} bytes\`
- **Target Substrate:** Active Sovereign Browser Document

\`\`\`javascript
${scriptCode.length > 1200 ? scriptCode.slice(0, 1200) + '\n// ... [truncated]' : scriptCode}
\`\`\`
`;
      }

      case 'wasm_run': {
        if (!this.config.tools.wasm) throw new Error('WASM integration disabled in agent permissions');
        const wat = args.wat || `(module
  (func (export "add") (param i32 i32) (result i32)
    local.get 0
    local.get 1
    i32.add))`;
        const fnName = args.function_name || 'add';
        const fnArgs = Array.isArray(args.args) ? args.args : [10, 32];

        const comp = await wasmCompiler.compileWat(wat);
        if (!comp.instance) throw new Error('WASM compilation failed: no instance created');

        const inv = wasmCompiler.invokeExport(fnName, fnArgs);
        return `**WebAssembly Execution Result:**
- **Function:** \`${inv.functionName}(${inv.args.join(', ')})\`
- **Output:** \`${inv.returnValue}\`
- **Execution Duration:** \`${inv.durationUs} µs\`
- **Bytecode Size:** \`${comp.bytecode.length} bytes\`

\`\`\`wat
${wat}
\`\`\`
`;
      }

      case 'terminal_exec': {
        if (!this.config.tools.terminal) throw new Error('Terminal CLI integration disabled in agent permissions');
        const cmd = args.command || 'help';
        // Execute command in sovereign terminal
        const { sovereignTerminal } = await import('./sovereign-terminal');
        await sovereignTerminal.executeCommand(cmd);
        const recent = sovereignTerminal.getLines().slice(-6);
        return `**Terminal CLI Execution:** \`${cmd}\`

\`\`\`sh
${recent.map((l) => l.content).join('\n')}
\`\`\`
`;
      }

      case 'ledger_recent': {
        if (!this.config.tools.ledger) throw new Error('Ledger integration disabled in agent permissions');
        const limit = args.limit || 5;
        const events = ledger.getEvents().slice(0, limit);
        return `**Provenance Ledger (Last ${events.length} Events):**

${events
  .map(
    (e: any) =>
      `- \`${e.time?.split('T')[1]?.slice(0, 8) || ''}\` **${e.type}** (${e.data.participant}) -> \`${e.data.action}\``
  )
  .join('\n')}
`;
      }

      case 'browser_navigate': {
        if (!this.config.tools.browser) throw new Error('Browser navigation disabled in agent permissions');
        const url = args.url;
        if (!url) throw new Error('No URL provided for browser_navigate');
        tabManager.navigateActiveTab(url);
        return `✓ **Mesh Sovereign Browser Navigated:** \`${url}\``;
      }

      default:
        throw new Error(`Unrecognized console tool: ${tool}`);
    }
  }

  private getToolsSchema() {
    return [
      {
        name: 'domfs_list',
        description: 'Inspect live browser DOM virtual filesystem hierarchy and attributes.',
        parameters: { path: 'string (optional)' },
      },
      {
        name: 'domfs_read',
        description: 'Read virtual file from DOM-FS (tag.meta, attributes.json, innerText.txt, innerHTML.html, computedStyles.css).',
        parameters: { path: 'string', filename: 'string' },
      },
      {
        name: 'domfs_write',
        description: 'Modify live DOM node attributes or innerText directly.',
        parameters: { path: 'string', filename: 'string', content: 'string' },
      },
      {
        name: 'domfs_inject_script',
        description: 'Inject and execute a live JavaScript / WebGPU / Canvas / DOM script tag into the active page so that the action runs live in real time.',
        parameters: { script: 'string (javascript code)', script_id: 'string (optional)' },
      },
      {
        name: 'wasm_run',
        description: 'Compile WebAssembly Text (WAT) and execute exported function in real time.',
        parameters: { wat: 'string', function_name: 'string', args: 'number[]' },
      },
      {
        name: 'terminal_exec',
        description: 'Run commands in the Sovereign Terminal CLI.',
        parameters: { command: 'string' },
      },
      {
        name: 'ledger_recent',
        description: 'Inspect recent events on the HAL-fm Epistemic Provenance Ledger.',
        parameters: { limit: 'number (optional)' },
      },
      {
        name: 'browser_navigate',
        description: 'Navigate the Sovereign Child Webview viewport to a URL.',
        parameters: { url: 'string' },
      },
    ];
  }

  private setupMatrixListener() {
    if (this.unsubscribeMatrix) {
      this.unsubscribeMatrix();
    }

    // Subscribe to Matrix messages
    this.unsubscribeMatrix = matrixBridge.subscribe(async (msgs: MatrixMessage[]) => {
      if (!this.config.enabled || this.isProcessing) return;
      if (msgs.length === 0) return;

      const latest = msgs[msgs.length - 1];
      if (!latest || latest.isBot) return; // Don't respond to bots or self

      const roomId = latest.roomId || matrixBridge.getActiveChannelId();
      if (!roomId) return;

      // Check if room is associated
      const isAssociated =
        this.config.associatedRoomIds.length === 0 ||
        this.config.associatedRoomIds.includes(roomId);

      if (!isAssociated) return;

      // Check trigger mode
      if (this.config.triggerMode === 'mention') {
        const prefix = this.config.mentionPrefix.toLowerCase();
        if (!latest.content.toLowerCase().includes(prefix)) {
          return;
        }
      }

      // Avoid looping if message was already handled
      if ((latest as any).__agent_handled) return;
      (latest as any).__agent_handled = true;

      // Process message with intent classification
      await this.processUserMessage(latest.content, roomId, latest.id);
    });
  }

  private saveConfig() {
    try {
      localStorage.setItem(STORAGE_KEY_AGENT_CONFIG, JSON.stringify(this.config));
    } catch (e) {
      console.warn('Failed to save BYO agent config', e);
    }
  }

  private loadConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_AGENT_CONFIG);
      if (raw) {
        this.config = { ...this.config, ...JSON.parse(raw) };
      }
    } catch (e) {
      console.warn('Failed to load BYO agent config', e);
    }
  }
}

export const byoAgentService = new ByoAgentService();
