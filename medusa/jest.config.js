// Jest for medusa/ unit tests. The integration scripts
// (`test:integration:*`) predate any test tree here and match nothing by
// themselves — they were never configured with a jest config. This config
// keeps that true: with TEST_TYPE=integration:* the matchers scope to
// integration-tests/, and without it (bun run test:unit) they scope to the
// source tree, so the two never pick up each other's tests.
//
// `roots` is scoped per mode deliberately: scanning the whole root would
// collide on the `acw-medusa` haste name (package.json vs the generated
// .medusa/server/package.json). Runtime imports here are CommonJS
// (@medusajs/utils dist), so no ESM machinery is needed beyond the
// transform; @swc/jest handles the TS.
const testType = process.env.TEST_TYPE ?? "";
const integration = testType.startsWith("integration");

module.exports = {
  testEnvironment: "node",
  roots: integration ? ["<rootDir>/integration-tests"] : ["<rootDir>/src"],
  testMatch: integration
    ? ["**/?(*.)+(spec|test).[jt]s?(x)"]
    : ["**/*.test.ts"],
  testPathIgnorePatterns: ["/node_modules/", "/dist/"],
  transform: {
    "^.+\\.ts$": [
      "@swc/jest",
      {
        jsc: { target: "es2022" },
        module: { type: "commonjs" },
      },
    ],
  },
  testTimeout: 10000,
};
