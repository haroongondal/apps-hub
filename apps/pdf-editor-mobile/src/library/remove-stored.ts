import { pruneConcepts } from '@apps-hub/knowledge-core';

import { openKnowledge } from '../nexus/worker';
import { refreshTodayShare } from '../nexus/today-share';
import { deleteItem } from '../places/sync';

import { itemDir } from './paths';
import { removeItems, trackRemoval } from './remove-items';

/** Deletes items for good, from Stream or Library. Throws when some are still there. */
export const removeStored = (ids: readonly string[]): Promise<void> => trackRemoval(remove(ids));

async function remove(ids: readonly string[]): Promise<void> {
  const kn = await openKnowledge();
  const failed = await removeItems(ids, {
    deleteItem,
    removeFiles: (id) => itemDir(id).delete(),
    tidy: async () => {
      await pruneConcepts(kn.lib.db); // topic names that only the deleted items mentioned
      await refreshTodayShare();
    },
  });
  if (failed.length) throw new Error(failed.length === 1 ? 'One item could not be deleted.' : `${failed.length} items could not be deleted.`);
}
