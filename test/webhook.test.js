import { describe, it, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/webhook.js';

function createMockRes() {
  const res = {
    statusCode: null,
    body: undefined,
    headers: {},
    ended: false,
    setHeader(name, value) {
      this.headers[name] = value;
      return this;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    send(payload) {
      this.body = payload;
      this.ended = true;
      return this;
    },
    end() {
      this.ended = true;
      return this;
    }
  };
  return res;
}

function createTextWebhookBody(from, text) {
  return {
    entry: [
      {
        changes: [
          {
            value: {
              messages: [
                {
                  from,
                  type: 'text',
                  text: { body: text }
                }
              ]
            }
          }
        ]
      }
    ]
  };
}

function createButtonWebhookBody(from, id, title) {
  return {
    entry: [
      {
        changes: [
          {
            value: {
              messages: [
                {
                  from,
                  type: 'interactive',
                  interactive: {
                    type: 'button_reply',
                    button_reply: { id, title }
                  }
                }
              ]
            }
          }
        ]
      }
    ]
  };
}

function createRequestWelcomeWebhookBody(from) {
  return {
    entry: [
      {
        changes: [
          {
            value: {
              messages: [
                {
                  from,
                  type: 'request_welcome'
                }
              ]
            }
          }
        ]
      }
    ]
  };
}

describe('WhatsApp Webhook Handler', () => {
  const originalEnv = { ...process.env };
  let fetchMock;
  let originalFetch;

  beforeEach(() => {
    process.env.VERIFY_TOKEN = 'test_verify_token';
    process.env.PHONE_NUMBER_ID = '1234567890';
    process.env.WHATSAPP_TOKEN = 'test_wa_token';

    originalFetch = globalThis.fetch;
    fetchMock = mock.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => ''
    }));
    globalThis.fetch = fetchMock;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env = { ...originalEnv };
    mock.restoreAll();
  });

  it('verifies GET webhook with valid token and returns challenge', async () => {
    const req = {
      method: 'GET',
      query: {
        'hub.mode': 'subscribe',
        'hub.verify_token': 'test_verify_token',
        'hub.challenge': 'challenge_123'
      }
    };
    const res = createMockRes();

    await handler(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body, 'challenge_123');
  });

  it('rejects GET webhook with invalid token with 403', async () => {
    const req = {
      method: 'GET',
      query: {
        'hub.mode': 'subscribe',
        'hub.verify_token': 'wrong_token',
        'hub.challenge': 'challenge_123'
      }
    };
    const res = createMockRes();

    await handler(req, res);

    assert.equal(res.statusCode, 403);
    assert.equal(res.ended, true);
  });

  it('ignores status updates and returns 200 without calling WhatsApp API', async () => {
    const req = {
      method: 'POST',
      body: {
        entry: [
          {
            changes: [
              {
                value: {
                  statuses: [{ id: 'wamid.123', status: 'delivered' }]
                }
              }
            ]
          }
        ]
      }
    };
    const res = createMockRes();

    await handler(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(fetchMock.mock.callCount(), 0);
  });

  for (const greeting of ['hi', 'Hello', 'HEY', 'namaste', 'Hii', ' start ']) {
    it(`sends two messages in order for greeting "${greeting}"`, async () => {
      const req = {
        method: 'POST',
        body: createTextWebhookBody('919811675192', greeting)
      };
      const res = createMockRes();

      await handler(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(fetchMock.mock.callCount(), 2);

      const [firstCall, secondCall] = fetchMock.mock.calls;
      assert.equal(
        firstCall.arguments[0],
        'https://graph.facebook.com/v25.0/1234567890/messages'
      );
      assert.equal(firstCall.arguments[1].headers.Authorization, 'Bearer test_wa_token');

      const firstBody = JSON.parse(firstCall.arguments[1].body);
      assert.deepEqual(firstBody, {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: '919811675192',
        type: 'text',
        text: {
          body: 'Namaste 🙏 Welcome to Modern Audio Co., a trusted name in professional sound solutions. With roots in Chandni Chowk, we proudly serve venues and clients across India.'
        }
      });

      const secondBody = JSON.parse(secondCall.arguments[1].body);
      assert.deepEqual(secondBody, {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: '919811675192',
        type: 'interactive',
        interactive: {
          type: 'button',
          body: {
            text: 'Are you looking for a sound system for your space?'
          },
          action: {
            buttons: [
              { type: 'reply', reply: { id: 'ans_yes', title: 'Yes' } },
              { type: 'reply', reply: { id: 'ans_no', title: 'No' } }
            ]
          }
        }
      });
    });
  }

  it('sends two messages in order for request_welcome', async () => {
    const req = {
      method: 'POST',
      body: createRequestWelcomeWebhookBody('919811675192')
    };
    const res = createMockRes();

    await handler(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(fetchMock.mock.callCount(), 2);

    const [firstCall, secondCall] = fetchMock.mock.calls;
    assert.equal(
      firstCall.arguments[0],
      'https://graph.facebook.com/v25.0/1234567890/messages'
    );
    assert.equal(firstCall.arguments[1].headers.Authorization, 'Bearer test_wa_token');

    const firstBody = JSON.parse(firstCall.arguments[1].body);
    assert.deepEqual(firstBody, {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '919811675192',
      type: 'text',
      text: {
        body: 'Namaste 🙏 Welcome to Modern Audio Co., a trusted name in professional sound solutions. With roots in Chandni Chowk, we proudly serve venues and clients across India.'
      }
    });

    const secondBody = JSON.parse(secondCall.arguments[1].body);
    assert.deepEqual(secondBody, {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '919811675192',
      type: 'interactive',
      interactive: {
        type: 'button',
        body: {
          text: 'Are you looking for a sound system for your space?'
        },
        action: {
          buttons: [
            { type: 'reply', reply: { id: 'ans_yes', title: 'Yes' } },
            { type: 'reply', reply: { id: 'ans_no', title: 'No' } }
          ]
        }
      }
    });
  });

  it('replies and logs { phone, answer: "yes" } when customer taps ans_yes', async () => {
    const logMock = mock.method(console, 'log', () => {});
    const req = {
      method: 'POST',
      body: createButtonWebhookBody('919811675192', 'ans_yes', 'Yes')
    };
    const res = createMockRes();

    await handler(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(fetchMock.mock.callCount(), 1);

    const sentBody = JSON.parse(fetchMock.mock.calls[0].arguments[1].body);
    assert.deepEqual(sentBody, {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '919811675192',
      type: 'text',
      text: {
        body: 'Thank you 🙏 Our audio specialist will connect with you shortly to assist you further.'
      }
    });

    assert.equal(logMock.mock.callCount(), 1);
    assert.deepEqual(logMock.mock.calls[0].arguments[0], {
      phone: '919811675192',
      answer: 'yes'
    });
  });

  it('replies and logs { phone, answer: "no" } when customer taps ans_no', async () => {
    const logMock = mock.method(console, 'log', () => {});
    const req = {
      method: 'POST',
      body: createButtonWebhookBody('919899154003', 'ans_no', 'No')
    };
    const res = createMockRes();

    await handler(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(fetchMock.mock.callCount(), 1);

    const sentBody = JSON.parse(fetchMock.mock.calls[0].arguments[1].body);
    assert.deepEqual(sentBody, {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '919899154003',
      type: 'text',
      text: {
        body: 'No problem at all 🙏 Whenever you need an audio system in the future, Modern Audio Co. will be glad to assist you.'
      }
    });

    assert.equal(logMock.mock.callCount(), 1);
    assert.deepEqual(logMock.mock.calls[0].arguments[0], {
      phone: '919899154003',
      answer: 'no'
    });
  });

  it('stays silent and returns 200 for non-greeting free text', async () => {
    const req = {
      method: 'POST',
      body: createTextWebhookBody('919811675192', 'I need 4 line array speakers for an auditorium')
    };
    const res = createMockRes();

    await handler(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(fetchMock.mock.callCount(), 0);
  });

  it('always returns 200 even if fetch throws an error', async () => {
    const errorMock = mock.method(console, 'error', () => {});
    globalThis.fetch = mock.fn(async () => {
      throw new Error('Network failure');
    });

    const req = {
      method: 'POST',
      body: createTextWebhookBody('919811675192', 'hi')
    };
    const res = createMockRes();

    await handler(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(errorMock.mock.callCount(), 2);
  });
});
