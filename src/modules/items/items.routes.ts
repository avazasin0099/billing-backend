import { Router } from 'express';
import { ItemsController } from './items.controller';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { UserRole } from '../../shared/constants';
import { validateRequest } from '../../middleware/validate-request';
import { createItemSchema, updateItemSchema, importItemsSchema } from './items.validation';

const router = Router();

router.use(authenticate);

router.get('/meta', ItemsController.getMeta);
router.get('/', ItemsController.list);
router.get('/:id', ItemsController.getById);

// Manager / Owner only modifications
const managers = authorize([UserRole.OWNER, UserRole.MANAGER]);
router.post('/', managers, validateRequest(createItemSchema), ItemsController.create);
router.patch('/:id', managers, validateRequest(updateItemSchema), ItemsController.update);
router.post('/import', managers, validateRequest(importItemsSchema), ItemsController.importItems);

export default router;
