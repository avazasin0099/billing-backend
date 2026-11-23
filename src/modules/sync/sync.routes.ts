import { Router } from 'express';
import { SyncController } from './sync.controller';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { validateRequest } from '../../middleware/validate-request';
import { UserRole } from '../../shared/constants';
import { pushEventsSchema } from './sync.validation';

const router = Router();

router.use(authenticate);

router.post('/events', validateRequest(pushEventsSchema), SyncController.pushEvents);
// Conflicts expose other staff members' sales and price overrides — managers only.
router.get('/conflicts', authorize([UserRole.OWNER, UserRole.MANAGER]), SyncController.getConflicts);

export default router;
