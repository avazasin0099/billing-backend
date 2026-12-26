import { User } from '../../database/associations';
import { UserRole } from '../constants';

/**
 * The business owner's name, printed on the automatic shop stamp on bills. The first owner
 * account of the business (the one that signed up); '' when there is none.
 */
export async function ownerNameOf(businessId: string | undefined | null): Promise<string> {
  if (!businessId) return '';
  const owner = await User.findOne({
    where: { businessId, role: UserRole.OWNER },
    attributes: ['name'],
    order: [['createdAt', 'ASC']],
  });
  return owner?.name || '';
}
