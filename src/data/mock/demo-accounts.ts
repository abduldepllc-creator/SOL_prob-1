/**
 * Predictable development accounts for the mock adapter.
 * These are NOT real people and the credentials only work with DATA_ADAPTER=mock.
 * The second account exists to demonstrate (and test) per-user data isolation.
 */
export const DEMO_ACCOUNTS = [
  {
    id: "d0000000-0000-4000-8000-000000000001",
    email: "demo@bijliwise.test",
    password: "bijliwise-demo",
    fullName: "Demo Household",
  },
  {
    id: "d0000000-0000-4000-8000-000000000002",
    email: "neighbour@bijliwise.test",
    password: "bijliwise-demo",
    fullName: "Demo Neighbour",
  },
] as const;

export const PRIMARY_DEMO_ACCOUNT = DEMO_ACCOUNTS[0];
