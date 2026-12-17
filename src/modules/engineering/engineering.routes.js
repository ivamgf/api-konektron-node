import { Router } from 'express';
import { authenticate } from '#middlewares/authenticate.js';
import { currentAccount, requireSection } from '#middlewares/authorize.js';
import {
  canAccessSection,
  IMPLEMENTED_SECTIONS,
  plansWithSection,
  SECTION_PROJECT_TYPE,
  SECTIONS,
  STANDALONE_SECTIONS,
} from '#config/plans.js';

// RF6 - catálogo de seções. O front usa /sections para montar o menu.
const router = Router();
router.use(authenticate);

router.get('/sections', async (req, res) => {
  const account = await currentAccount(req);
  res.json(
    Object.values(SECTIONS).map((key) => {
      const implemented = IMPLEMENTED_SECTIONS.includes(key);
      return {
        key,
        enabled: canAccessSection(account, key),
        plans: plansWithSection(key),
        implemented,
        projectType: SECTION_PROJECT_TYPE[key] ?? null,
        standalone: Boolean(STANDALONE_SECTIONS[key]),
        route: implemented ? (STANDALONE_SECTIONS[key] ?? `/api/v1/projects/:projectId/${key}`) : null,
      };
    }),
  );
});

// Seções ainda não implementadas respondem 501
for (const section of Object.values(SECTIONS)) {
  if (IMPLEMENTED_SECTIONS.includes(section)) continue;
  router.use(`/${section}`, requireSection(section), (_req, res) =>
    res.status(501).json({ error: `Seção "${section}" ainda não implementada` }),
  );
}

export default router;
