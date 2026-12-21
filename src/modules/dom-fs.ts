/**
 * DOM-FS: DOM-as-a-Filesystem Substrate for Mesh Browser.
 * Exposes the active web page and browser DOM tree as a navigable,
 * inspectable, and editable hierarchical virtual filesystem.
 */

import { ledger } from './provenance-ledger';

export interface DomDirectoryEntry {
  name: string;
  path: string;
  tag: string;
  id: string;
  classes: string[];
  childCount: number;
}

export interface DomFileEntry {
  name: string;
  size: number;
  type: 'meta' | 'json' | 'text' | 'html' | 'css';
  description: string;
}

export interface DomDirectoryListing {
  currentPath: string;
  targetNode: Element | Document;
  directories: DomDirectoryEntry[];
  files: DomFileEntry[];
}

export interface DomQueryResult {
  path: string;
  tag: string;
  id: string;
  classes: string[];
  snippet: string;
}

class DOMFileSystem {
  private activeTargetDocument: Document = document;
  private currentPath: string = '/';
  private highlightOverlay: HTMLElement | null = null;

  constructor() {
    this.createHighlightOverlay();
  }

  public setTargetDocument(doc: Document): void {
    this.activeTargetDocument = doc;
    this.currentPath = '/';
  }

  public getTargetDocument(): Document {
    return this.activeTargetDocument;
  }

  public getCurrentPath(): string {
    return this.currentPath;
  }

  public setCurrentPath(path: string): boolean {
    const resolved = this.resolve(path);
    if (resolved) {
      this.currentPath = this.getPath(resolved);
      return true;
    }
    return false;
  }

  /**
   * Resolves a Unix-style path into a DOM Node.
   * Supports: '/', '..', '.', element tags, #ids, and index-based selectors.
   */
  public resolve(pathStr: string, fromNode?: Node): Element | Document | null {
    const root = this.activeTargetDocument;
    if (!pathStr || pathStr === '/' || pathStr === '~') {
      return root;
    }

    let current: Node = fromNode || (pathStr.startsWith('/') ? root : this.resolve(this.currentPath) || root);
    const segments = pathStr.split('/').filter(Boolean);

    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i].trim();
      if (!seg || seg === '.') continue;

      if (seg === '..') {
        if (current === root) continue;
        current = (current as Element).parentElement || root;
        continue;
      }

      if (seg === 'document' || seg === 'doc') {
        current = root;
        continue;
      }

      if (current === root) {
        current = root.documentElement;
        if (seg === 'html') continue;
      }

      const elem = current as Element;
      const children: Element[] = Array.from(elem.children || []);

      // 1. Direct ID match: "#id" or "tag#id"
      let found: Element | undefined;
      if (seg.startsWith('#')) {
        const id = seg.slice(1);
        found = children.find((c) => c.id === id);
      } else if (seg.includes('#')) {
        const [tag, id] = seg.split('#');
        found = children.find((c) => c.tagName.toLowerCase() === tag.toLowerCase() && c.id === id);
      } else if (seg.includes('.')) {
        const [tag, ...classes] = seg.split('.');
        found = children.find((c) => {
          const matchTag = !tag || c.tagName.toLowerCase() === tag.toLowerCase();
          const matchClass = classes.every((cls) => c.classList.contains(cls));
          return matchTag && matchClass;
        });
      } else if (/^\[\d+\]$/.test(seg)) {
        const idx = parseInt(seg.replace(/\[|\]/g, ''), 10);
        found = children[idx];
      } else if (/^\d+$/.test(seg)) {
        const idx = parseInt(seg, 10);
        found = children[idx];
      } else {
        found = children.find((c) => c.tagName.toLowerCase() === seg.toLowerCase());
      }

      if (!found) {
        return null;
      }
      current = found;
    }

    return current as Element | Document;
  }

  /**
   * Generates a canonical filesystem path for a DOM element.
   */
  public getPath(node: Node | null): string {
    if (!node || node === this.activeTargetDocument) return '/';
    if (node === this.activeTargetDocument.documentElement) return '/html';

    const parts: string[] = [];
    let cur: Node | null = node;

    while (cur && cur !== this.activeTargetDocument && cur.nodeType === Node.ELEMENT_NODE) {
      const elem = cur as Element;
      let name = elem.tagName.toLowerCase();
      if (elem.id) {
        name += `#${elem.id}`;
      } else if (elem.classList.length > 0) {
        name += `.${Array.from(elem.classList)[0]}`;
      } else if (elem.parentElement) {
        const siblings = Array.from(elem.parentElement.children).filter((c) => c.tagName === elem.tagName);
        if (siblings.length > 1) {
          const idx = siblings.indexOf(elem);
          name += `[${idx}]`;
        }
      }
      parts.unshift(name);
      cur = elem.parentElement;
    }

    return '/' + parts.join('/');
  }

  /**
   * Lists subdirectories (child elements) and virtual files for a given DOM path.
   */
  public listDirectory(pathStr = this.currentPath): DomDirectoryListing {
    const target = this.resolve(pathStr) || this.activeTargetDocument;
    const isDoc = target === this.activeTargetDocument;
    const elem = isDoc ? (this.activeTargetDocument.documentElement as Element) : (target as Element);
    const children: Element[] = isDoc ? [this.activeTargetDocument.documentElement] : Array.from(elem.children || []);

    const directories: DomDirectoryEntry[] = children.map((c) => ({
      name: this.formatNodeDirName(c),
      path: this.getPath(c),
      tag: c.tagName.toLowerCase(),
      id: c.id || '',
      classes: Array.from(c.classList),
      childCount: c.children.length,
    }));

    const files: DomFileEntry[] = [
      {
        name: 'tag.meta',
        size: JSON.stringify(this.getMeta(elem)).length,
        type: 'meta',
        description: 'Node metadata (tag, nodeType, children count)',
      },
      {
        name: 'attributes.json',
        size: JSON.stringify(this.getAttributes(elem)).length,
        type: 'json',
        description: 'HTML attributes key-value map (editable)',
      },
      {
        name: 'innerText.txt',
        size: (elem.textContent || '').trim().length,
        type: 'text',
        description: 'Raw inner text content (editable)',
      },
      {
        name: 'innerHTML.html',
        size: (elem.innerHTML || '').length,
        type: 'html',
        description: 'Rendered inner HTML markup (editable)',
      },
      {
        name: 'computedStyles.css',
        size: 512,
        type: 'css',
        description: 'Active computed CSS rules for element',
      },
      {
        name: 'metrics.json',
        size: JSON.stringify(this.getMetrics(elem)).length,
        type: 'json',
        description: 'BoundingClientRect dimensions & coordinate box',
      },
      {
        name: 'dataset.json',
        size: JSON.stringify(this.getDataset(elem)).length,
        type: 'json',
        description: 'Data-* attributes dictionary',
      },
    ];

    return {
      currentPath: this.getPath(target),
      targetNode: target,
      directories,
      files,
    };
  }

  /**
   * Reads a virtual file from the active DOM path.
   */
  public readFile(pathStr: string, filename: string): string {
    const target = this.resolve(pathStr);
    if (!target) throw new Error(`Path not found: ${pathStr}`);
    const elem = target === this.activeTargetDocument ? this.activeTargetDocument.documentElement : (target as Element);

    switch (filename) {
      case 'tag.meta':
        return JSON.stringify(this.getMeta(elem), null, 2);
      case 'attributes.json':
        return JSON.stringify(this.getAttributes(elem), null, 2);
      case 'innerText.txt':
        return (elem as HTMLElement).innerText || elem.textContent || '';
      case 'innerHTML.html':
        return elem.innerHTML || '';
      case 'computedStyles.css':
        return this.getComputedStylesString(elem);
      case 'metrics.json':
        return JSON.stringify(this.getMetrics(elem), null, 2);
      case 'dataset.json':
        return JSON.stringify(this.getDataset(elem), null, 2);
      default:
        throw new Error(`File not found: ${filename}. Available: [tag.meta, attributes.json, innerText.txt, innerHTML.html, computedStyles.css, metrics.json, dataset.json]`);
    }
  }

  /**
   * Writes to a virtual file in the DOM-FS, modifying the actual live DOM!
   */
  public writeFile(pathStr: string, filename: string, content: string): boolean {
    const target = this.resolve(pathStr);
    if (!target) throw new Error(`Path not found: ${pathStr}`);
    if (target === this.activeTargetDocument) throw new Error('Cannot write directly to Document root');
    const elem = target as HTMLElement;

    if (filename === 'innerText.txt') {
      elem.innerText = content;
    } else if (filename === 'innerHTML.html') {
      elem.innerHTML = content;
    } else if (filename === 'attributes.json') {
      try {
        const parsed = JSON.parse(content);
        Object.entries(parsed).forEach(([k, v]) => {
          elem.setAttribute(k, String(v));
        });
      } catch (e: unknown) {
        throw new Error(`Invalid JSON format for attributes: ${e instanceof Error ? e.message : String(e)}`);
      }
    } else if (filename === 'dataset.json') {
      try {
        const parsed = JSON.parse(content);
        Object.entries(parsed).forEach(([k, v]) => {
          elem.dataset[k] = String(v);
        });
      } catch (e: unknown) {
        throw new Error(`Invalid JSON format for dataset: ${e instanceof Error ? e.message : String(e)}`);
      }
    } else {
      throw new Error(`File "${filename}" is read-only. Writable files: [innerText.txt, innerHTML.html, attributes.json, dataset.json]`);
    }

    ledger.record({
      type: 'org.halfm.domfs.file.written',
      resource: `domfs://${pathStr}/${filename}`,
      action: 'write_dom_file',
      participant: 'human',
      participantId: 'local-user',
      consentBasis: 'explicit_user_action',
      metadata: { path: pathStr, filename, byteLength: content.length },
    });

    return true;
  }

  /**
   * Injects and executes a live <script> tag into the active DOM-FS target document.
   * Enables Needle 3 autonomous in-console live action (animations, UI mutations, widgets, shaders).
   */
  public injectLiveScript(scriptCode: string, scriptId = `needle3-script-${Date.now()}`): { scriptId: string; success: boolean } {
    const doc = this.activeTargetDocument || document;
    const existing = doc.getElementById(scriptId);
    if (existing) existing.remove();

    const script = doc.createElement('script');
    script.id = scriptId;
    script.type = 'module';
    script.textContent = scriptCode;
    (doc.head || doc.body || doc.documentElement).appendChild(script);

    ledger.record({
      type: 'org.halfm.domfs.script.injected',
      resource: `domfs://script#${scriptId}`,
      action: 'inject_live_script',
      participant: 'agent',
      participantId: 'needle3-intent-engine',
      consentBasis: 'delegated_policy',
      metadata: { scriptId, byteLength: scriptCode.length },
    });

    return { scriptId, success: true };
  }

  /**
   * Appends a child element to a DOM directory (mkdir/touch).
   */
  public createNode(parentPath: string, tagName: string, attributes?: Record<string, string>, textContent?: string): Element {
    const target = this.resolve(parentPath);
    if (!target) throw new Error(`Parent path not found: ${parentPath}`);
    const parent = target === this.activeTargetDocument ? this.activeTargetDocument.body : (target as Element);

    const newElem = this.activeTargetDocument.createElement(tagName.toLowerCase());
    if (attributes) {
      Object.entries(attributes).forEach(([k, v]) => newElem.setAttribute(k, v));
    }
    if (textContent) {
      newElem.textContent = textContent;
    }

    parent.appendChild(newElem);

    const newPath = this.getPath(newElem);
    ledger.record({
      type: 'org.halfm.domfs.node.created',
      resource: `domfs://${newPath}`,
      action: 'create_dom_node',
      participant: 'human',
      participantId: 'local-user',
      consentBasis: 'explicit_user_action',
      metadata: { tag: tagName, parent: parentPath },
    });

    return newElem;
  }

  /**
   * Deletes a DOM node directory (rm -rf).
   */
  public deleteNode(pathStr: string): boolean {
    const target = this.resolve(pathStr);
    if (!target || target === this.activeTargetDocument || target === this.activeTargetDocument.documentElement) {
      throw new Error(`Cannot delete root or non-existent path: ${pathStr}`);
    }
    const elem = target as Element;
    elem.remove();

    ledger.record({
      type: 'org.halfm.domfs.node.deleted',
      resource: `domfs://${pathStr}`,
      action: 'delete_dom_node',
      participant: 'human',
      participantId: 'local-user',
      consentBasis: 'explicit_user_action',
      metadata: { path: pathStr },
    });

    return true;
  }

  /**
   * Executes querySelectorAll and returns matching DOM-FS paths.
   */
  public query(selector: string, fromPath = '/'): DomQueryResult[] {
    const base = this.resolve(fromPath) || this.activeTargetDocument;
    const searchRoot = base === this.activeTargetDocument ? this.activeTargetDocument : (base as Element);
    const matches = Array.from(searchRoot.querySelectorAll(selector));

    return matches.slice(0, 50).map((el) => ({
      path: this.getPath(el),
      tag: el.tagName.toLowerCase(),
      id: el.id,
      classes: Array.from(el.classList),
      snippet: (el.outerHTML || '').slice(0, 100).replace(/\s+/g, ' '),
    }));
  }

  /**
   * Pulses a visual highlight box around the target DOM node.
   */
  public highlightNode(pathStr: string): void {
    const target = this.resolve(pathStr);
    if (!target || target === this.activeTargetDocument) return;
    const elem = target as HTMLElement;

    if (!this.highlightOverlay) {
      this.createHighlightOverlay();
    }

    const rect = elem.getBoundingClientRect();
    if (this.highlightOverlay) {
      this.highlightOverlay.style.top = `${rect.top + window.scrollY}px`;
      this.highlightOverlay.style.left = `${rect.left + window.scrollX}px`;
      this.highlightOverlay.style.width = `${rect.width}px`;
      this.highlightOverlay.style.height = `${rect.height}px`;
      this.highlightOverlay.style.opacity = '1';

      setTimeout(() => {
        if (this.highlightOverlay) this.highlightOverlay.style.opacity = '0';
      }, 1600);
    }
  }

  private createHighlightOverlay(): void {
    const overlay = document.createElement('div');
    overlay.id = 'domfsHighlightOverlay';
    overlay.style.position = 'fixed';
    overlay.style.pointerEvents = 'none';
    overlay.style.border = '2px solid #58a6ff';
    overlay.style.backgroundColor = 'rgba(88, 166, 255, 0.2)';
    overlay.style.borderRadius = '4px';
    overlay.style.zIndex = '999999';
    overlay.style.transition = 'opacity 0.3s ease';
    overlay.style.opacity = '0';
    document.body.appendChild(overlay);
    this.highlightOverlay = overlay;
  }

  private formatNodeDirName(el: Element): string {
    let name = el.tagName.toLowerCase();
    if (el.id) {
      name += `#${el.id}`;
    } else if (el.classList.length > 0) {
      name += `.${Array.from(el.classList)[0]}`;
    }
    return name;
  }

  private getMeta(el: Element): Record<string, unknown> {
    return {
      tagName: el.tagName,
      id: el.id || null,
      classList: Array.from(el.classList),
      nodeType: el.nodeType,
      childElementCount: el.childElementCount,
      childNodesCount: el.childNodes.length,
      isConnected: el.isConnected,
    };
  }

  private getAttributes(el: Element): Record<string, string> {
    const map: Record<string, string> = {};
    for (let i = 0; i < el.attributes.length; i++) {
      const attr = el.attributes[i];
      map[attr.name] = attr.value;
    }
    return map;
  }

  private getDataset(el: Element): Record<string, string> {
    if (el instanceof HTMLElement) {
      return { ...el.dataset } as Record<string, string>;
    }
    return {};
  }

  private getMetrics(el: Element): Record<string, number> {
    const r = el.getBoundingClientRect();
    return {
      width: Math.round(r.width),
      height: Math.round(r.height),
      top: Math.round(r.top),
      left: Math.round(r.left),
      bottom: Math.round(r.bottom),
      right: Math.round(r.right),
    };
  }

  private getComputedStylesString(el: Element): string {
    const cs = window.getComputedStyle(el);
    const properties = [
      'display',
      'position',
      'flex-direction',
      'justify-content',
      'align-items',
      'grid-template-columns',
      'width',
      'height',
      'margin',
      'padding',
      'color',
      'background-color',
      'font-family',
      'font-size',
      'font-weight',
      'border',
      'border-radius',
      'z-index',
      'opacity',
      'overflow',
    ];
    return properties.map((p) => `  ${p}: ${cs.getPropertyValue(p)};`).join('\n');
  }
}

export const domFS = new DOMFileSystem();
