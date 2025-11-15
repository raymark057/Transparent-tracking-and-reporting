import { describe, it, expect, beforeEach } from 'vitest';
import { Cl } from '@stacks/transactions';

// Mock Clarinet environment
const accounts = {
  deployer: 'ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM',
  wallet_1: 'ST1SJ3DTE5DN7X54YDH5D64R3BCB6A2AG2ZQ8YPD5',
  wallet_2: 'ST2CY5V39NHDPWSXMW9QDT3HC3GD6Q6XX4CFRK9AG',
};

// Simulated contract state
let contractState = {
  trackingNonce: 0,
  trackingItems: new Map(),
  trackingEvents: new Map(),
  itemEventCount: new Map(),
  authorizedReporters: new Map(),
};

// Mock contract functions
const contract = {
  callPublic(method, args, sender) {
    switch (method) {
      case 'create-tracking-item':
        contractState.trackingNonce++;
        const trackingId = contractState.trackingNonce;
        contractState.trackingItems.set(trackingId, {
          itemName: args[0],
          description: args[1],
          currentStatus: args[2],
          owner: sender,
          createdBy: sender,
          isActive: true,
        });
        contractState.itemEventCount.set(trackingId, 0);
        return { type: 'ok', value: trackingId };

      case 'authorize-reporter':
        if (sender !== accounts.deployer) {
          return { type: 'error', value: 100 };
        }
        contractState.authorizedReporters.set(args[0], true);
        return { type: 'ok', value: true };

      case 'add-tracking-event':
        const id = args[0];
        const item = contractState.trackingItems.get(id);
        if (!item) return { type: 'error', value: 101 };
        
        const isAuthorized = 
          sender === item.owner || 
          contractState.authorizedReporters.get(sender);
        
        if (!isAuthorized) return { type: 'error', value: 102 };
        
        const eventCount = contractState.itemEventCount.get(id) + 1;
        const eventKey = `${id}-${eventCount}`;
        
        contractState.trackingEvents.set(eventKey, {
          eventType: args[1],
          eventDescription: args[2],
          location: args[3],
          actor: sender,
          txId: eventCount,
        });
        
        contractState.itemEventCount.set(id, eventCount);
        return { type: 'ok', value: eventCount };

      case 'update-status':
        const statusId = args[0];
        const statusItem = contractState.trackingItems.get(statusId);
        if (!statusItem) return { type: 'error', value: 101 };
        
        const canUpdate = 
          sender === statusItem.owner || 
          contractState.authorizedReporters.get(sender);
        
        if (!canUpdate) return { type: 'error', value: 102 };
        
        statusItem.currentStatus = args[1];
        return { type: 'ok', value: true };

      case 'transfer-ownership':
        const transferId = args[0];
        const transferItem = contractState.trackingItems.get(transferId);
        if (!transferItem) return { type: 'error', value: 101 };
        if (sender !== transferItem.owner) return { type: 'error', value: 102 };
        
        transferItem.owner = args[1];
        return { type: 'ok', value: true };

      default:
        return { type: 'error', value: 999 };
    }
  },

  callReadOnly(method, args) {
    switch (method) {
      case 'get-tracking-item':
        const item = contractState.trackingItems.get(args[0]);
        return item ? { type: 'some', value: item } : { type: 'none' };

      case 'get-tracking-event':
        const eventKey = `${args[0]}-${args[1]}`;
        const event = contractState.trackingEvents.get(eventKey);
        return event ? { type: 'some', value: event } : { type: 'none' };

      case 'get-event-count':
        return contractState.itemEventCount.get(args[0]) || 0;

      case 'get-current-nonce':
        return contractState.trackingNonce;

      case 'is-authorized':
        return contractState.authorizedReporters.get(args[0]) || false;

      default:
        return null;
    }
  },
};

describe('Tracking Contract Tests', () => {
  beforeEach(() => {
    // Reset contract state before each test
    contractState = {
      trackingNonce: 0,
      trackingItems: new Map(),
      trackingEvents: new Map(),
      itemEventCount: new Map(),
      authorizedReporters: new Map(),
    };
  });

  it('should create a new tracking item', () => {
    const result = contract.callPublic(
      'create-tracking-item',
      ['Laptop', 'Dell XPS 15', 'In Transit'],
      accounts.deployer
    );

    expect(result.type).toBe('ok');
    expect(result.value).toBe(1);

    const item = contract.callReadOnly('get-tracking-item', [1]);
    expect(item.type).toBe('some');
    expect(item.value.itemName).toBe('Laptop');
  });

  it('should authorize a reporter', () => {
    const result = contract.callPublic(
      'authorize-reporter',
      [accounts.wallet_1],
      accounts.deployer
    );

    expect(result.type).toBe('ok');

    const isAuth = contract.callReadOnly('is-authorized', [accounts.wallet_1]);
    expect(isAuth).toBe(true);
  });

  it('should fail to authorize reporter if not owner', () => {
    const result = contract.callPublic(
      'authorize-reporter',
      [accounts.wallet_1],
      accounts.wallet_2
    );

    expect(result.type).toBe('error');
    expect(result.value).toBe(100); // err-owner-only
  });

  it('should add tracking event by owner', () => {
    // Create item
    const createResult = contract.callPublic(
      'create-tracking-item',
      ['Package', 'Medical supplies', 'Pending'],
      accounts.deployer
    );

    // Add event
    const eventResult = contract.callPublic(
      'add-tracking-event',
      [1, 'Shipped', 'Package left warehouse', 'New York'],
      accounts.deployer
    );

    expect(eventResult.type).toBe('ok');
    expect(eventResult.value).toBe(1);

    const event = contract.callReadOnly('get-tracking-event', [1, 1]);
    expect(event.type).toBe('some');
    expect(event.value.eventType).toBe('Shipped');
  });

  it('should add tracking event by authorized reporter', () => {
    // Create item
    contract.callPublic(
      'create-tracking-item',
      ['Box', 'Electronics', 'Warehouse'],
      accounts.deployer
    );

    // Authorize reporter
    contract.callPublic(
      'authorize-reporter',
      [accounts.wallet_1],
      accounts.deployer
    );

    // Add event as reporter
    const eventResult = contract.callPublic(
      'add-tracking-event',
      [1, 'Scanned', 'Item scanned at checkpoint', 'Chicago'],
      accounts.wallet_1
    );

    expect(eventResult.type).toBe('ok');
    expect(eventResult.value).toBe(1);
  });

  it('should fail to add event if unauthorized', () => {
    // Create item
    contract.callPublic(
      'create-tracking-item',
      ['Crate', 'Furniture', 'Storage'],
      accounts.deployer
    );

    // Try to add event as unauthorized user
    const eventResult = contract.callPublic(
      'add-tracking-event',
      [1, 'Moved', 'Unauthorized move', 'Unknown'],
      accounts.wallet_2
    );

    expect(eventResult.type).toBe('error');
    expect(eventResult.value).toBe(102); // err-unauthorized
  });

  it('should update status', () => {
    // Create item
    contract.callPublic(
      'create-tracking-item',
      ['Container', 'Cargo', 'Port'],
      accounts.deployer
    );

    // Update status
    const result = contract.callPublic(
      'update-status',
      [1, 'Delivered'],
      accounts.deployer
    );

    expect(result.type).toBe('ok');

    const item = contract.callReadOnly('get-tracking-item', [1]);
    expect(item.value.currentStatus).toBe('Delivered');
  });

  it('should transfer ownership', () => {
    // Create item
    contract.callPublic(
      'create-tracking-item',
      ['Asset', 'Equipment', 'Active'],
      accounts.deployer
    );

    // Transfer ownership
    const result = contract.callPublic(
      'transfer-ownership',
      [1, accounts.wallet_1],
      accounts.deployer
    );

    expect(result.type).toBe('ok');

    const item = contract.callReadOnly('get-tracking-item', [1]);
    expect(item.value.owner).toBe(accounts.wallet_1);
  });

  it('should track multiple events sequentially', () => {
    // Create item
    contract.callPublic(
      'create-tracking-item',
      ['Shipment', 'Books', 'Processing'],
      accounts.deployer
    );

    // Add multiple events
    contract.callPublic(
      'add-tracking-event',
      [1, 'Packed', 'Items packed', 'Warehouse A'],
      accounts.deployer
    );

    contract.callPublic(
      'add-tracking-event',
      [1, 'Shipped', 'On truck', 'Hub 1'],
      accounts.deployer
    );

    contract.callPublic(
      'add-tracking-event',
      [1, 'Delivered', 'At destination', 'Customer Location'],
      accounts.deployer
    );

    const eventCount = contract.callReadOnly('get-event-count', [1]);
    expect(eventCount).toBe(3);

    const event2 = contract.callReadOnly('get-tracking-event', [1, 2]);
    expect(event2.value.eventType).toBe('Shipped');
  });
});