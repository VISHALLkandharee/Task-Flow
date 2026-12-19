import { Router } from 'express';
import {
  updateProfile,
  changePassword,
  updateWorkspace,
  deleteWorkspace,
} from '../controllers/setting.controller';
import protectUser from '../middlewares/Protect_User';
import { authRateLimiter } from '../middlewares/Rate_Limiter';

const router = Router();

router.use(protectUser);

router.patch('/profile', updateProfile);
// Verifies the current password, so limit it like login
router.patch('/password', authRateLimiter, changePassword);
router.patch('/workspace', updateWorkspace);
router.delete('/workspace', deleteWorkspace);

export default router;