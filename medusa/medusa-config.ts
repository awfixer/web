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

const resendModules = resendApiKey
  ? [
      {
        resolve: '@medusajs/medusa/notification',
        options: {
          providers: [
            {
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
            },
          ],
        },
      },
    ]
  : []

const stripeApiKey =
  process.env.STRIPE_API_KEY || process.env.STRIPE_SECRET_KEY
// Account-level Default configuration: card/wallets + Klarna/Affirm/Amazon Pay
// + Stripe Stablecoins & Crypto (enabled on this PMC).
const stripePaymentMethodConfiguration =
  process.env.STRIPE_PAYMENT_METHOD_CONFIGURATION ||
  'pmc_1TygbAIWyzmMy2KjCuFyh6H0'

const stripeModules = stripeApiKey
  ? [
      {
        resolve: '@medusajs/medusa/payment',
        options: {
          providers: [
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
          ],
        },
      },
    ]
  : []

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
  modules: [...redisModules, ...resendModules, ...stripeModules],
})
