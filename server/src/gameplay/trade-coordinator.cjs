'use strict';

const { randomUUID } = require('node:crypto');
const createInventory = require('./inventory.cjs');
const definitions = new Map(createInventory.itemDefinitions.map(item => [item.id, item]));
const locks = new Map(); // Shared across coordinator instances, keyed by roleId.
const MAX_COPPER = 0x7fffffff;
const itemFields = new Set(['slot', 'id', 'count', 'bind']);
const isPlainItem = item => Object.keys(item).every(key => itemFields.has(key));

function reject(code, message) {
  throw Object.assign(new Error(message), { code });
}

function validateBag(role) {
  const bag = role.inventory;
  if (!bag || !Number.isInteger(bag.pages) || bag.pages < 1 || bag.pages > 10 || !Array.isArray(bag.slots)) {
    reject('INVALID_INVENTORY', 'Invalid trade inventory');
  }
  const seen = new Set();
  for (const item of bag.slots) {
    if (!item || !Number.isInteger(item.slot) || item.slot < 0 || item.slot >= 100 + bag.pages * 30
      || seen.has(item.slot) || !Number.isSafeInteger(item.count) || item.count <= 0) {
      reject('INVALID_INVENTORY', 'Invalid or duplicate inventory slot');
    }
    seen.add(item.slot);
  }
}

module.exports = function createTradeCoordinator({ inventory = createInventory({}) } = {}) {
  function resolveItems(role, items) {
    if (!Array.isArray(items) || items.length > 5) reject('INVALID_OFFER', 'Trade accepts at most 5 item lines per side');
    const seen = new Set();
    return items.map(offer => {
      if (!offer || !Number.isInteger(offer.slot) || offer.slot < 100
        || offer.slot >= 100 + role.inventory.pages * 30 || seen.has(offer.slot)
        || !Number.isSafeInteger(offer.count) || offer.count <= 0) {
        reject('INVALID_OFFER', 'Invalid or duplicate trade slot/count');
      }
      seen.add(offer.slot);
      const item = inventory.hasItem(role, offer.slot, offer.count);
      if (!item || (offer.id !== undefined && offer.id !== item.id)
        || (offer.itemId !== undefined && offer.itemId !== item.id)) {
        reject('ITEM_CHANGED', 'Trade item is missing or changed');
      }
      const definition = definitions.get(item.id);
      // Only known, plain, unbound bag items: grant cannot preserve instance metadata yet.
      if (!definition || definition.kind === 2 || item.bind !== false
        || !isPlainItem(item)
        || offer.count > (definition.stack || 99)) {
        reject('UNTRADEABLE_ITEM', 'Trade requires a plain unbound item');
      }
      return { id: item.id, slot: item.slot, count: offer.count, bind: item.bind };
    });
  }

  async function executeSwap(roleA, itemsA, copperA, roleB, itemsB, copperB) {
    if (!roleA || !roleB || !Number.isSafeInteger(roleA.id) || !Number.isSafeInteger(roleB.id)
      || roleA.id <= 0 || roleB.id <= 0 || roleA.id === roleB.id) {
      reject('INVALID_ROLES', 'Trade needs two distinct role IDs');
    }
    const ids = [roleA.id, roleB.id].sort((a, b) => a - b), tradeId = randomUUID();
    if (ids.some(id => locks.has(id))) reject('TRADE_LOCKED', 'A role is already executing a trade');
    for (const id of ids) locks.set(id, tradeId);
    try {
      const offers = structuredClone([itemsA, itemsB]);
      // Acquire before yielding so overlapping Promise.all calls are rejected.
      await Promise.resolve();
      // Everything from drafting through publication below is synchronous.
      const roles = [roleA, roleB], outgoing = [copperA, copperB];
      const drafts = roles.map(role => ({ ...role, ...structuredClone({
        inventory: role.inventory, wallet: role.wallet, copper: role.copper ?? 0,
      }) }));
      const plans = drafts.map((draft, i) => {
        validateBag(draft);
        const amount = outgoing[i];
        if (!Number.isSafeInteger(amount) || amount < 0 || amount > MAX_COPPER
          || !Number.isSafeInteger(draft.copper) || draft.copper < amount) {
          reject('INVALID_COPPER', 'Invalid or insufficient trade copper');
        }
        const balance = draft.copper - amount + outgoing[1 - i];
        if (!Number.isSafeInteger(balance) || balance < 0) reject('INVALID_COPPER', 'Trade copper balance overflow');
        draft.copper = balance;
        return resolveItems(draft, offers[i]);
      });
      if (!plans[0].length && !plans[1].length && copperA === 0 && copperB === 0) {
        reject('EMPTY_TRADE', 'Trade must exchange an item or copper');
      }
      for (let i = 0; i < 2; i++) {
        // Use the shared transaction engine with a no-op save, never live persistence.
        createInventory.transaction(drafts[i], tx => {
          for (const item of plans[i]) tx.consume(item.slot, item.count);
          for (const item of plans[1 - i]) {
            // add() stacks by ID/bind; never mix a plain transfer into a special instance.
            if (drafts[i].inventory.slots.some(target => target.slot >= 100 && target.id === item.id
              && target.bind === false && !isPlainItem(target))) {
              reject('UNTRADEABLE_ITEM', 'Cannot merge trade items into instance metadata');
            }
            tx.grant(item.id, item.count, item);
          }
        }, inventory);
      }
      const receipt = { tradeId, roleA: roleA.id, roleB: roleB.id, timestamp: Date.now(), success: true };
      const keys = ['inventory', 'wallet', 'copper'];
      const before = roles.map(role => keys.map(key => Object.getOwnPropertyDescriptor(role, key)));
      try {
        // Publish BOTH roles in one synchronous block; no callbacks, saves or await.
        for (let i = 0; i < 2; i++) {
          roles[i].inventory = drafts[i].inventory;
          if (drafts[i].wallet != null) roles[i].wallet = drafts[i].wallet;
          roles[i].copper = drafts[i].copper;
        }
      } catch (error) {
        roles.forEach((role, i) => keys.forEach((key, k) => {
          if (before[i][k]) Object.defineProperty(role, key, before[i][k]);
          else delete role[key];
        }));
        throw error;
      }
      return receipt;
    } finally {
      for (const id of ids) if (locks.get(id) === tradeId) locks.delete(id);
    }
  }

  return { executeSwap };
};
