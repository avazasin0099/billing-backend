import { Router } from 'express';
import { CategoriesController } from './categories.controller';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { UserRole } from '../../shared/constants';
import { z } from 'zod';
import { validateRequest } from '../../middleware/validate-request';
import { uuidParams } from '../../shared/validation/common';

const router = Router();

router.use(authenticate);

// Any authenticated staff can read the category list (needed by the Add Item picker).
router.get('/', CategoriesController.list);

const categoryBody = z.object({
  name: z.string().trim().min(1, 'Category name is required').max(60),
  businessType: z.string().trim().max(40).optional(),
});
const createCategorySchema = z.object({ body: categoryBody });
const renameCategorySchema = z.object({ params: uuidParams, body: categoryBody.pick({ name: true }) });

// Manager / Owner only modifications.
router.post('/', authorize([UserRole.OWNER, UserRole.MANAGER]), validateRequest(createCategorySchema), CategoriesController.create);
router.patch('/:id', authorize([UserRole.OWNER, UserRole.MANAGER]), validateRequest(renameCategorySchema), CategoriesController.update);
router.delete('/:id', authorize([UserRole.OWNER, UserRole.MANAGER]), CategoriesController.remove);

export default router;
