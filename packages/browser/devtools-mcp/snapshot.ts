// Copyright 2025 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.
//
// From chrome-devtools-mcp 1.17.0 (c8b74b6), src/TextSnapshot.ts and src/formatters/snapshotFormatter.ts. Changed for this plugin: whole pages only, without what ties them to the DevTools panels and to
// other tools, and the uids are kept here.

import type {ElementHandle, Page, SerializedAXNode} from 'puppeteer-core';

export interface TextSnapshotNode extends SerializedAXNode {
  id: string;
  backendNodeId?: number;
  loaderId?: string;
  children: TextSnapshotNode[];
}

/**
 * InlineTextBox nodes are layout line fragments of a StaticText node. They
 * repeat the parent text, have no backendNodeId and cannot be targeted by
 * tools.
 */
function isLayoutOnlyNode(node: SerializedAXNode): boolean {
  return node.role === 'InlineTextBox';
}

/** A page's uids: an element keeps its own from snapshot to snapshot, until the page loads another document. */
export class PageSnapshots {
  static #nextSnapshotId = 1;

  readonly #page: Page;
  readonly #uniqueBackendNodeIdToUid = new Map<string, string>();
  #idToNode = new Map<string, TextSnapshotNode>();

  constructor(page: Page) {
    this.#page = page;
    page.on('framenavigatednewdocument', frame => {
      if (frame.parentFrame()) {
        return;
      }
      this.#idToNode = new Map();
      this.#uniqueBackendNodeIdToUid.clear();
    });
  }

  /** The page as text, each element with its uid. */
  async take(): Promise<string> {
    const rootNode = await this.#page.accessibility.snapshot({
      includeIframes: true,
      interestingOnly: true,
    });
    if (!rootNode) {
      throw new Error('Failed to create accessibility snapshot');
    }
    const snapshotId = PageSnapshots.#nextSnapshotId++;
    // Iterate through the whole accessibility node tree and assign node ids that
    // will be used for the tree serialization and mapping ids back to nodes.
    let idCounter = 0;
    const idToNode = new Map<string, TextSnapshotNode>();
    const seenUniqueIds = new Set<string>();

    const assignIds = (node: SerializedAXNode): TextSnapshotNode => {
      let id = '';
      const {backendNodeId, loaderId} = node as TextSnapshotNode;
      if (backendNodeId !== undefined) {
        const uniqueBackendId = `${loaderId}_${backendNodeId}`;
        const existingUid = this.#uniqueBackendNodeIdToUid.get(uniqueBackendId);
        if (existingUid !== undefined) {
          id = existingUid;
        } else {
          // Only generate a new ID if we have not seen the node before.
          id = `${snapshotId}_${idCounter++}`;
          this.#uniqueBackendNodeIdToUid.set(uniqueBackendId, id);
        }
        seenUniqueIds.add(uniqueBackendId);
      }

      const nodeWithId: TextSnapshotNode = {
        ...node,
        id,
        children: (node.children ?? [])
          .filter(child => !isLayoutOnlyNode(child))
          .map(child => assignIds(child)),
      };

      // The AXNode for an option doesn't contain its `value`.
      // Therefore, set text content of the option as value.
      if (node.role === 'option' && node.name) {
        nodeWithId.value = node.name.toString();
      }

      if (id) {
        idToNode.set(id, nodeWithId);
      }
      return nodeWithId;
    };

    const root = assignIds(rootNode);
    this.#idToNode = idToNode;
    // Clean up unique IDs that we did not see anymore.
    for (const key of this.#uniqueBackendNodeIdToUid.keys()) {
      if (!seenUniqueIds.has(key)) {
        this.#uniqueBackendNodeIdToUid.delete(key);
      }
    }
    return new SnapshotFormatter().format(root);
  }

  async getElementByUid(uid: string): Promise<ElementHandle<Element>> {
    const node = this.#idToNode.get(uid);
    const handle = await node?.elementHandle().catch(() => null);
    if (!handle) {
      throw new Error(`no element ${uid} on the page now: read the tab again`);
    }
    return handle as ElementHandle<Element>;
  }

  getAXNodeByUid(uid: string): TextSnapshotNode | undefined {
    return this.#idToNode.get(uid);
  }
}

class SnapshotFormatter {
  format(root: TextSnapshotNode): string {
    return this.#formatNode(root, 0);
  }

  #shouldSkipNode(node: TextSnapshotNode): boolean {
    return (
      node.role === 'LineBreak'
    );
  }

  #getOrigin(url?: string): string | undefined {
    if (!url) {
      return undefined;
    }
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // Ignore invalid URLs.
    }
    return undefined;
  }

  #formatNode(node: TextSnapshotNode, depth = 0, origin?: string): string {
    if (depth > 0 && this.#shouldSkipNode(node)) {
      return '';
    }
    const isRootWebArea = node.role === 'RootWebArea';
    const nodeOrigin = isRootWebArea ? undefined : origin;
    const childOrigin = isRootWebArea ? this.#getOrigin(node.url) : origin;

    const chunks: string[] = [];
    const attributes = this.#getAttributes(node, nodeOrigin);
    const line =
      ' '.repeat(depth * 2) +
      attributes.join(' ') +
      '\n';
    chunks.push(line);

    if (!this.#hasRedundantTextChildren(node)) {
      for (const child of node.children) {
        chunks.push(this.#formatNode(child, depth + 1, childOrigin));
      }
    }
    return chunks.join('');
  }

  #hasRedundantTextChildren(node: TextSnapshotNode): boolean {
    if (!node.name || node.children.length === 0) {
      return false;
    }
    let text = '';
    for (const child of node.children) {
      if (this.#shouldSkipNode(child)) {
        continue;
      }
      if (
        child.role !== 'StaticText' ||
        child.children.length !== 0
      ) {
        return false;
      }
      text += child.name ?? '';
    }
    return stripWhitespace(text) === stripWhitespace(node.name);
  }

  #getAttributes(
    serializedAXNodeRoot: TextSnapshotNode,
    origin?: string,
  ): string[] {
    const attributes: string[] = [];
    if (serializedAXNodeRoot.id) {
      attributes.push(`uid=${serializedAXNodeRoot.id}`);
    }

    if (
      serializedAXNodeRoot.role &&
      serializedAXNodeRoot.role !== 'StaticText'
    ) {
      attributes.push(
        serializedAXNodeRoot.role === 'none'
          ? 'ignored'
          : serializedAXNodeRoot.role,
      );
    }
    if (serializedAXNodeRoot.name) {
      attributes.push(`"${serializedAXNodeRoot.name}"`);
    }

    const simpleAttrs = this.#getAttributesMap(
      serializedAXNodeRoot,
      /* excludeSpecial */ true,
      origin,
    );

    const isOption = serializedAXNodeRoot.role === 'option';
    for (const attr of Object.keys(serializedAXNodeRoot).sort()) {
      if (excludedAttributes.has(attr)) {
        continue;
      }

      const mapped = booleanPropertyMap[attr];
      if (
        mapped &&
        simpleAttrs[mapped] &&
        !(isOption && mapped === 'selectable')
      ) {
        attributes.push(mapped);
      }

      const val = simpleAttrs[attr];
      if (isOption && attr === 'value' && val === serializedAXNodeRoot.name) {
        continue;
      }
      if (val === true) {
        attributes.push(attr);
      } else if (typeof val === 'string' || typeof val === 'number') {
        attributes.push(`${attr}="${val}"`);
      }
    }

    return attributes;
  }

  #getAttributesMap(
    node: TextSnapshotNode,
    excludeSpecial = false,
    origin?: string,
  ): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    if (!excludeSpecial) {
      if (node.id) {
        result.id = node.id;
      }
      if (node.role) {
        result.role = node.role;
      }
      if (node.name) {
        result.name = node.name;
      }
    }

    // Re-implementing the exact logic from original function for #getAttributes to be safe:
    return {
      ...result,
      ...this.#extractedAttributes(node, origin),
    };
  }

  #extractedAttributes(
    node: TextSnapshotNode,
    origin?: string,
  ): Record<string, unknown> {
    const result: Record<string, unknown> = {};

    for (const attr of Object.keys(node).sort()) {
      if (excludedAttributes.has(attr)) {
        continue;
      }
      const value = (node as unknown as Record<string, unknown>)[attr];
      if (typeof value === 'boolean') {
        if (booleanPropertyMap[attr]) {
          result[booleanPropertyMap[attr]] = true;
        }
        if (value) {
          result[attr] = true;
        }
      } else if (typeof value === 'string') {
        if (value === '') {
          continue;
        }
        if (attr === 'url') {
          if (value.startsWith('data:')) {
            result[attr] = value.length > 64 ? `${value.slice(0, 64)}…` : value;
          } else if (
            origin &&
            value.startsWith(origin + '/') &&
            !value.startsWith(origin + '//')
          ) {
            result[attr] = value.slice(origin.length);
          } else {
            result[attr] = value;
          }
        } else {
          result[attr] = value;
        }
      } else if (typeof value === 'number') {
        result[attr] = value;
      }
    }
    return result;
  }
}

const booleanPropertyMap: Record<string, string> = {
  disabled: 'disableable',
  expanded: 'expandable',
  focused: 'focusable',
  selected: 'selectable',
};

const excludedAttributes = new Set([
  'id',
  'role',
  'name',
  'elementHandle',
  'children',
  'backendNodeId',
  'loaderId',
]);

function stripWhitespace(text: string): string {
  return text.replace(/\s+/g, '');
}
