import { Router } from "express";
import { registerUser, loginUser, logout, logoutAll, refreshToken, getMe, googleAuth } from "../controllers/auth.controller";
import validateSchema from "../middlewares/Validate_Schemas";
import { RegisterSchema, LoginSchema } from "../lib/AuthValidators";
import protectUser from "../middlewares/Protect_User";
import { authRateLimiter } from "../middlewares/Rate_Limiter";

const router = Router()

// Credential endpoints get a stricter per-IP limit against brute force
router.post("/register", authRateLimiter, validateSchema(RegisterSchema), registerUser)
router.post("/login", authRateLimiter, validateSchema(LoginSchema), loginUser)
router.post("/google", authRateLimiter, googleAuth)
router.post("/logout", logout)
router.post("/logout-all", protectUser, logoutAll)
router.post("/refresh", refreshToken)
router.get("/me", protectUser, getMe)


export default router