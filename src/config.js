// The item catalogue is shared with the Lambda API so both sides agree on valid items.
// Faculty email domains and the coordinator code are enforced on the server
// (see scripts/deploy.mjs). They are no longer in the browser.
import { CATALOGUE } from '../backend/src/catalogue.js';

export { CATALOGUE, CATEGORIES } from '../backend/src/catalogue.js';

export const itemById = (id) => CATALOGUE.find((i) => i.id === id);
