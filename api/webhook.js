const GRAPH_API_VERSION = 'v25.0';

const GREETINGS = new Set(['hi', 'hello', 'hey', 'namaste', 'hii', 'start', 'hi modern audio co.', 'hi modern audio co., i\'d like to discuss an audio requirement.']);

const WELCOME_TEXT =
  "Namaste 🙏 Welcome to Modern Audio Co., a trusted name in professional sound solutions. With roots in Chandni Chowk, we proudly serve venues and clients across India.";

const QUALIFICATION_BODY = 'Are you looking for a sound system for your space?';

const YES_REPLY_TEXT =
  'Thank you 🙏 Our audio specialist will connect with you shortly to assist you further.';

const NO_REPLY_TEXT =
  'No problem at all 🙏 Whenever you need an audio system in the future, Modern Audio Co. will be glad to assist you.';

/**
 * Send a WhatsApp Cloud API message payload to the recipient.
 * Logs any HTTP or network errors without throwing so the webhook can always return 200 OK.
 */
async function sendWhatsAppMessage(to, payload) {
  const phoneNumberId = process.env.PHONE_NUMBER_ID;
  const token = process.env.WHATSAPP_TOKEN;

  if (!phoneNumberId || !token) {
    console.error('Missing PHONE_NUMBER_ID or WHATSAPP_TOKEN environment variable.');
    return;
  }

  const url = `https://graph.facebook.com/${GRAPH_API_VERSION}/${phoneNumberId}/messages`;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        ...payload
      })
    });

    if (!response.ok) {
      const errorBody = await response.text();
      console.error(`WhatsApp API error (${response.status}):`, errorBody);
    }
  } catch (error) {
    console.error('Failed to send WhatsApp message:', error);
  }
}

function buildTextPayload(body) {
  return {
    type: 'text',
    text: { body }
  };
}

function buildQualificationPayload() {
  return {
    type: 'interactive',
    interactive: {
      type: 'button',
      body: {
        text: QUALIFICATION_BODY
      },
      action: {
        buttons: [
          { type: 'reply', reply: { id: 'ans_yes', title: 'Yes' } },
          { type: 'reply', reply: { id: 'ans_no', title: 'No' } }
        ]
      }
    }
  };
}

function handleVerification(req, res) {
  const mode = req.query?.['hub.mode'];
  const token = req.query?.['hub.verify_token'];
  const challenge = req.query?.['hub.challenge'];

  if (mode === 'subscribe' && token && token === process.env.VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }

  return res.status(403).end();
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    return handleVerification(req, res);
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).end();
  }

  try {
    const value = req.body?.entry?.[0]?.changes?.[0]?.value;

    // Ignore status updates (sent/delivered/read) and non-message events
    if (
      !value ||
      Array.isArray(value.statuses) ||
      !Array.isArray(value.messages) ||
      value.messages.length === 0
    ) {
      return res.status(200).end();
    }

    const message = value.messages[0];
    const from = message?.from;

    if (!from) {
      return res.status(200).end();
    }

    const buttonId = message?.interactive?.button_reply?.id?.trim().toLowerCase();

    if (buttonId === 'ans_yes') {
      await sendWhatsAppMessage(from, buildTextPayload(YES_REPLY_TEXT));
      console.log({ phone: from, answer: 'yes' });
      return res.status(200).end();
    }

    if (buttonId === 'ans_no') {
      await sendWhatsAppMessage(from, buildTextPayload(NO_REPLY_TEXT));
      console.log({ phone: from, answer: 'no' });
      return res.status(200).end();
    }

    const text = message?.text?.body?.trim().toLowerCase() ?? '';
    const isGreeting = !buttonId && GREETINGS.has(text);
    const isRequestWelcome = message?.type === 'request_welcome';

    if (isRequestWelcome || isGreeting) {
      await sendWhatsAppMessage(from, buildTextPayload(WELCOME_TEXT));
      await sendWhatsAppMessage(from, buildQualificationPayload());
      return res.status(200).end();
    }

    // Non-greeting free text or unhandled interaction: stay silent for manual handoff
  } catch (error) {
    console.error('Webhook processing error:', error);
  }

  // Always return 200 OK so Meta does not retry
  return res.status(200).end();
}
