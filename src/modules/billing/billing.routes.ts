import { Router } from 'express';
import { BillingController } from './billing.controller';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { validateRequest } from '../../middleware/validate-request';
import { UserRole } from '../../shared/constants';
import { createInvoiceSchema, createReturnSchema } from './billing.validation';

const router = Router();

router.use(authenticate);

router.get('/', BillingController.list);
router.post('/', validateRequest(createInvoiceSchema), BillingController.create);
router.get('/:id', BillingController.getById);
router.post(
  '/:id/returns',
  authorize([UserRole.OWNER, UserRole.MANAGER]),
  validateRequest(createReturnSchema),
  BillingController.createReturn
);

export default router;
