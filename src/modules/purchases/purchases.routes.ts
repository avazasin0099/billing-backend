import { Router } from 'express';
import { PurchasesController } from './purchases.controller';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { validateRequest } from '../../middleware/validate-request';
import { UserRole } from '../../shared/constants';
import { createPurchaseSchema, updatePurchaseSchema, purchaseIdSchema } from './purchases.validation';

const router = Router();

router.use(authenticate);

const managers = authorize([UserRole.OWNER, UserRole.MANAGER]);

router.get('/', PurchasesController.list);
router.get('/:id', PurchasesController.getById);
router.post('/', managers, validateRequest(createPurchaseSchema), PurchasesController.create);
router.put('/:id', managers, validateRequest(updatePurchaseSchema), PurchasesController.update);
router.patch('/:id', managers, validateRequest(updatePurchaseSchema), PurchasesController.update);
router.delete('/:id', managers, validateRequest(purchaseIdSchema), PurchasesController.delete);

export default router;
