import { createRouter, authedQuery } from "./middleware";

export const vaultRouter = createRouter({
  list: authedQuery.query(async () => {
    return [];
  }),
});
