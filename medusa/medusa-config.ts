import { loadEnv, defineConfig } from '@medusajs/framework/utils'

loadEnv(process.env.NODE_ENV || 'development', process.cwd())

const redisUrl = process.env.REDIS_URL

// The production deployment runs multiple instances across two regions, so
// events, workflows, locks, and caching must be shared through Redis instead of
// the in-memory defaults. Local development uses the same modules via the
// docker-compose Redis instance.
const redisModules = redisUrl
  ? [
      {
        resolve: '@medusajs/medusa/event-bus-redis',
        options: {
          redisUrl,
          workerOptions: { concurrency: 1 },
        },
      },
      {
        resolve: '@medusajs/medusa/workflow-engine-redis',
        options: {
          redis: { redisUrl },
        },
      },
      {
        resolve: '@medusajs/medusa/locking',
        options: {
          providers: [
            {
              resolve: '@medusajs/medusa/locking-redis',
              id: 'locking-redis',
              is_default: true,
              options: { redisUrl },
            },
          ],
        },
      },
      {
        resolve: '@medusajs/medusa/caching',
        options: {
          providers: [
            {
              resolve: '@medusajs/medusa/caching-redis',
              id: 'caching-redis',
              is_default: true,
              options: { redisUrl },
            },
          ],
        },
      },
    ]
  : []

const resendApiKey = process.env.RESEND_API_KEY
const resendFrom =
  process.env.EMAIL_FROM ||
  process.env.RESEND_FROM_EMAIL ||
  'acw <noreply@acw.rest>'
const slackWebhookUrl = process.env.SLACK_WEBHOOK_URL
const adminUrl = process.env.ADMIN_URL || 'https://a.acw.rest/app'

const notificationProviders: Array<Record<string, any>> = []
if (resendApiKey) {
  notificationProviders.push({
    resolve: './src/modules/resend',
    id: 'resend',
    options: {
      channels: ['email'],
      apiKey: resendApiKey,
      from: resendFrom,
      ...(process.env.RESEND_REPLY_TO
        ? { replyTo: process.env.RESEND_REPLY_TO }
        : {}),
    },
  })
}
if (slackWebhookUrl) {
  notificationProviders.push({
    resolve: '@codee-sh/medusa-plugin-automations/providers/slack',
    id: 'mpn-slack',
    options: {
      channels: ['slack'],
      webhook_url: slackWebhookUrl,
      admin_url: adminUrl,
    },
  })
}

const notificationModules = notificationProviders.length
  ? [
      {
        resolve: '@medusajs/medusa/notification',
        options: {
          providers: notificationProviders,
        },
      },
    ]
  : []

const stripeApiKey =
  process.env.STRIPE_API_KEY || process.env.STRIPE_SECRET_KEY
// Account-level Default configuration: card/wallets + Klarna/Affirm/Amazon Pay
// + Stripe Stablecoins & Crypto (enabled on this PMC).
// Environment-specific: on any other Stripe account set
// STRIPE_PAYMENT_METHOD_CONFIGURATION (see .env.template) — this fallback id
// only exists on this deployment's Stripe account.
const stripePaymentMethodConfiguration =
  process.env.STRIPE_PAYMENT_METHOD_CONFIGURATION ||
  'pmc_1TygbAIWyzmMy2KjCuFyh6H0'

// Store credit is always available as a payment provider (it settles against
// the loyalty plugin's ledger), so the payment module is always configured.
// Stripe joins the same module when its key is present.
const paymentModule = [
  {
    resolve: '@medusajs/medusa/payment',
    // The store-credit provider settles against the loyalty plugin's ledger and
    // uses the locking/query modules, so expose them in the Payment module's
    // local container (providers only receive that container's cradle).
    definition: {
      dependencies: ['logger', 'store_credit', 'query', 'locking'],
    },
    options: {
      providers: [
        {
          resolve: './src/modules/store-credit-payment',
          options: {},
        },
        ...(stripeApiKey
          ? [
              {
                resolve: '@medusajs/medusa/payment-stripe',
                id: 'stripe',
                options: {
                  apiKey: stripeApiKey,
                  webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || '',
                  // Dynamic payment methods let the Stripe Dashboard config
                  // control which methods show (card wallets now, stablecoins
                  // once Stripe approves the Crypto payment method).
                  automaticPaymentMethods: true,
                  paymentMethodConfiguration: stripePaymentMethodConfiguration,
                  paymentDescription: 'acw order',
                  ...(process.env.STRIPE_API_VERSION
                    ? { apiVersion: process.env.STRIPE_API_VERSION }
                    : {}),
                },
              },
            ]
          : []),
      ],
    },
  },
]

module.exports = defineConfig({
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    redisUrl,
    http: {
      storeCors: process.env.STORE_CORS!,
      adminCors: process.env.ADMIN_CORS!,
      authCors: process.env.AUTH_CORS!,
      jwtSecret: process.env.JWT_SECRET,
      cookieSecret: process.env.COOKIE_SECRET,
    },
  },
  // @medusajs/cloud (Announcements) and @medusajs/draft-order (Orders >
  // Drafts) are added automatically by defineConfig. The loyalty plugin is
  // the only official plugin that must be registered explicitly.
  plugins: [
    {
      resolve: '@medusajs/loyalty-plugin',
      options: {},
    },
    {
      resolve: '@codee-sh/medusa-plugin-notification-emails',
      options: {
        // Order emails stay opt-in so this doesn't duplicate the custom
        // Resend order confirmation sent by src/subscribers/order-placed.ts.
        subscribers: {},
        customTranslations: {},
        extend: { services: [] },
      },
    },
    {
      resolve: '@codee-sh/medusa-plugin-automations',
      options: {
        automations: {
          actionsEnabled: {
            email: true,
            slack: Boolean(slackWebhookUrl),
          },
          extend: { actions: [] },
        },
      },
    },
    {
      resolve: '@reorderjs/reorder',
      options: {},
    },
  ],
  modules: [...redisModules, ...notificationModules, ...paymentModule],
})
