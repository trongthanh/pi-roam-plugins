// Copyright 2025 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.
//
// From chrome-devtools-mcp 1.17.0 (c8b74b6), src/tools/input.ts. Changed for this plugin: functions on a page instead of MCP tools; each one is an action for
// `WaitForHelper`. `append` is ours, and the keys' macOS editing commands.

import type {ElementHandle, KeyInput, Page} from 'puppeteer-core';
import {macCommand} from '../keys.ts';
import {ALT, CTRL, META, SHIFT} from '../protocol.ts';
import {parseKey} from './keyboard.ts';
import {raceWithSignal} from './race-with-signal.ts';
import type {PageSnapshots, TextSnapshotNode} from './snapshot.ts';

type Action = (signal: AbortSignal) => Promise<void>;

async function selectNativeSelectOption(
  handle: ElementHandle<Element>,
  signal: AbortSignal,
): Promise<boolean> {
  using selectHandle = await handle.evaluateHandle(node => {
    if (!(node instanceof HTMLOptionElement)) {
      return null;
    }

    const select = node.closest('select');
    if (!select || select.multiple || select.disabled || node.disabled) {
      return null;
    }

    const parentElement = node.parentElement;
    if (
      parentElement instanceof HTMLOptGroupElement &&
      parentElement.disabled
    ) {
      return null;
    }

    return select;
  });

  using select = selectHandle.asElement() as ElementHandle<Element> | null;
  if (!select) {
    return false;
  }

  using valueHandle = await handle.getProperty('value');

  const value = await valueHandle.jsonValue();
  if (typeof value !== 'string') {
    return false;
  }
  await select.asLocator().fill(value, {signal});

  return true;
}

export function click(snapshots: PageSnapshots, uid: string, double: boolean): Action {
  return async signal => {
    using handle = await snapshots.getElementByUid(uid);
    const isOption = snapshots.getAXNodeByUid(uid)?.role === 'option';
    if (double || !isOption || !(await selectNativeSelectOption(handle, signal))) {
      await handle.asLocator().click({count: double ? 2 : 1, signal});
    }
  };
}

export function clickAt(page: Page, x: number, y: number, double: boolean): Action {
  // Unlike locator actions, raw input takes no AbortSignal and does not return
  // while a JavaScript dialog is open.
  return signal => raceWithSignal(page.mouse.click(x, y, {count: double ? 2 : 1}), signal);
}

export function hover(snapshots: PageSnapshots, uid: string): Action {
  return async signal => {
    using handle = await snapshots.getElementByUid(uid);
    await handle.asLocator().hover({signal});
  };
}

export function drag(snapshots: PageSnapshots, from: string, to: string): Action {
  return async signal => {
    using fromHandle = await snapshots.getElementByUid(from);
    using toHandle = await snapshots.getElementByUid(to);
    await raceWithSignal((async () => {
      await fromHandle.drag(toHandle);
      await new Promise(resolve => setTimeout(resolve, 50));
      await toHandle.drop(fromHandle);
    })(), signal);
  };
}

// The AXNode for an option doesn't contain its `value`. We set text content of the option as value.
// If the form is a combobox, we need to find the correct option by its text value.
// To do that, loop through the children while checking which child's text matches the requested value (requested value is actually the text content).
// When the correct option is found, use the element handle to get the real value.
async function selectOption(
  handle: ElementHandle,
  aXNode: TextSnapshotNode,
  value: string,
  signal: AbortSignal,
): Promise<void> {
  let optionFound = false;
  for (const child of aXNode.children) {
    if (child.role === 'option' && child.name === value && child.value) {
      optionFound = true;
      using childHandle = await raceWithSignal(child.elementHandle(), signal);
      if (childHandle) {
        using childValueHandle = await raceWithSignal(
          childHandle.getProperty('value'),
          signal,
        );

        const childValue = await raceWithSignal(
          childValueHandle.jsonValue(),
          signal,
        );
        if (typeof childValue === 'string') {
          await handle.asLocator().fill(childValue, {signal});
        }

        break;
      }
    }
  }
  if (!optionFound) {
    const names = aXNode.children.flatMap(child => child.role === 'option' ? [child.name] : []);
    throw new Error(`no option ${JSON.stringify(value)}: it has ${JSON.stringify(names.slice(0, 50))}`);
  }
}

function hasOptionChildren(aXNode: TextSnapshotNode): boolean {
  return aXNode.children.some(child => child.role === 'option');
}

export function fill(page: Page, snapshots: PageSnapshots, uid: string, value: string): Action {
  return async signal => {
    using handle = await raceWithSignal(snapshots.getElementByUid(uid), signal);
    const aXNode = snapshots.getAXNodeByUid(uid);
    // We assume that combobox needs to be handled as select if it has
    // role='combobox' and option children.
    if (aXNode && aXNode.role === 'combobox' && hasOptionChildren(aXNode)) {
      return await raceWithSignal(selectOption(handle, aXNode, value, signal), signal);
    }
    const isToggle = await raceWithSignal(
      handle.evaluate(el => {
        if (el instanceof HTMLInputElement) {
          return el.type === 'checkbox' || el.type === 'radio';
        }
        const role = el.getAttribute('role');
        return role === 'checkbox' || role === 'radio' || role === 'switch';
      }),
      signal,
    );
    if (isToggle) {
      if (!['true', 'false'].includes(value)) {
        throw new Error(`a checkbox, radio button or switch takes "true" or "false", not ${JSON.stringify(value)}`);
      }
      return await handle.asLocator().fill(value === 'true', {signal});
    }
    // Increase timeout for longer input values.
    const timeoutPerChar = 10; // ms
    const fillTimeout = page.getDefaultTimeout() + value.length * timeoutPerChar;
    await handle.asLocator().setTimeout(fillTimeout).fill(value, {signal});
  };
}

/** Types after what the field holds. */
export function append(page: Page, snapshots: PageSnapshots, uid: string, text: string): Action {
  return async signal => {
    using handle = await snapshots.getElementByUid(uid);
    await raceWithSignal((async () => {
      await handle.evaluate(el => {
        (el as HTMLElement).focus();
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
          try {
            el.setSelectionRange(el.value.length, el.value.length);
          } catch {
            // A kind of field without a cursor to move.
          }
        } else {
          getSelection()?.selectAllChildren(el);
          getSelection()?.collapseToEnd();
        }
      });
      await page.keyboard.sendCharacter(text);
    })(), signal);
  };
}

const MODIFIERS: Readonly<Partial<Record<KeyInput, number>>> = {Alt: ALT, Control: CTRL, Meta: META, Shift: SHIFT};

export function pressKey(page: Page, keyInput: string, mac: boolean): Action {
  const [key, ...modifiers] = parseKey(keyInput.replace(/^Mod\+|(?<=\+)Mod\+/g, mac ? 'Meta+' : 'Control+'));
  return signal => raceWithSignal((async () => {
    const heldModifiers: KeyInput[] = [];
    try {
      for (const modifier of modifiers) {
        await page.keyboard.down(modifier);
        heldModifiers.push(modifier);
      }
      const command = mac
        ? macCommand(key, modifiers.reduce((held, modifier) => held | (MODIFIERS[modifier] ?? 0), 0))
        : undefined;
      await page.keyboard.press(key, command === undefined ? {} : {commands: [command]});
    } finally {
      // Release every modifier that was successfully pressed, even if a
      // later key event throws. Otherwise a failed press leaves modifiers
      // logically held down in the browser.
      for (const modifier of heldModifiers.toReversed()) {
        await page.keyboard.up(modifier);
      }
    }
  })(), signal);
}

export function uploadFile(page: Page, snapshots: PageSnapshots, uid: string, filePaths: string[]): Action {
  return async signal => {
    using handle = (await snapshots.getElementByUid(uid)) as ElementHandle<HTMLInputElement>;
    const isInput = await handle.evaluate(el => el instanceof HTMLInputElement && el.type === 'file');
    if (isInput) {
      return await raceWithSignal(handle.uploadFile(...filePaths), signal);
    }
    // Some sites use a proxy element to trigger file upload instead of
    // a type=file element. In this case, we want to default to
    // Page.waitForFileChooser() and upload the file this way.
    const [fileChooser] = await Promise.all([
      raceWithSignal(page.waitForFileChooser({timeout: 3000, signal}), signal),
      handle.asLocator().click({signal}),
    ]).catch(error => {
      if (signal.aborted) {
        throw error;
      }
      throw new Error('that element takes no file, and clicking it asked for none');
    });
    await raceWithSignal(fileChooser.accept(filePaths), signal);
  };
}
