// This file is required for Expo/React Native SQLite migrations - https://orm.drizzle.team/quick-sqlite/expo

import journal from './meta/_journal.json';
import m0000 from './0000_flimsy_plazm.sql';
import m0001 from './0001_sparkling_thanos.sql';
import m0002 from './0002_refetch-set-cards.sql';
import m0003 from './0003_mature_hitman.sql';
import m0004 from './0004_step1-cleanup.sql';
import m0005 from './0005_step2-catalogue.sql';
import m0006 from './0006_step4a-spares.sql';
import m0007 from './0007_step4a-drop-counts.sql';
import m0008 from './0008_step5-template-binders.sql';
import m0009 from './0009_step7-collection-binders.sql';
import m0010 from './0010_step8b-4x3-layout.sql';

  export default {
    journal,
    migrations: {
      m0000,
m0001,
m0002,
m0003,
m0004,
m0005,
m0006,
m0007,
m0008,
m0009,
m0010
    }
  }
  