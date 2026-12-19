import { asyncHandler } from "../lib/asyncHandler";
import { Request, Response } from "express";
import { prisma } from "../lib/prisma";
import ApiError from "../lib/ApiError";
import bcrypt from "bcryptjs";
import { issueSession, isRevoked, clearTokenCookies, verifyRefreshToken } from "../lib/jwt";
import { generateUniqueSlug } from "../lib/slug";
import { verifyGoogleIdToken } from "../lib/google";

// A real bcrypt hash (cost 12) of a random throwaway value. Comparing against it
// when the email is unknown makes "no such user" take as long as "wrong password",
// so response timing doesn't reveal which emails are registered.
const DUMMY_PASSWORD_HASH = "$2b$12$O2.jYTSXCOsyeENPpc/jnOULx.eNsKAgE3S4i2GnaC9p8/aFJHPhK";



export const registerUser = asyncHandler(async (req: Request, res: Response) => {
    const { name, email, password, workspaceName } = req.body;


  // 2. Check if user already exists
  const existingUser = await prisma.user.findUnique({ where: { email } });
  if (existingUser) {
    throw new ApiError('Email already in use', 409);
  }

  // 3. Hash password
  const hashedPassword = await bcrypt.hash(password, 12);

  // 4. Generate a unique workspace slug
  const finalSlug = await generateUniqueSlug(workspaceName);

  // 5. Create user + workspace + member in one transaction
  const { user, workspace } = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        name,
        email,
        password: hashedPassword,
      },
    });

    const workspace = await tx.workspace.create({
      data: {
        name: workspaceName,
        slug: finalSlug,
        members: {
          create: {
            userId: user.id,
            role: 'OWNER',
          },
        },
      },
    });

    return { user, workspace };
  });

  // 6. Issue tokens and set cookies
  issueSession(res, user);

  // 8. Return response (never return password)
  res.status(201).json({
    message: 'Account created successfully',
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
    },
    workspace: {
      id: workspace.id,
      name: workspace.name,
      slug: workspace.slug,
      plan: workspace.plan,
    },
  });
});


export const loginUser = asyncHandler(async (req:Request, res:Response) => {
    const { email, password } = req.body;


  const user = await prisma.user.findFirst({where:{email}, 
    include: {
      members: {
        include: { workspace: true },
        orderBy: { joinedAt: 'asc' },
      },
    },
  })

  // Same status, message and (roughly) timing for an unknown email, a wrong
  // password, and a Google-only account that has no password
  const isPasswordValid = await bcrypt.compare(password, user?.password ?? DUMMY_PASSWORD_HASH)

  if (!user || !user.password || !isPasswordValid) throw new ApiError("Incorrect email or password", 401)

  issueSession(res, user)


      //return response
     res.json({
    message: 'Login successful',
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
    },
    workspace: user.members[0]?.workspace || null,
    workspaces: user.members.map((m) => ({
      ...m.workspace,
      role: m.role,
    })),
  });
})



export const logout = asyncHandler(async (req: Request, res: Response) => {
  clearTokenCookies(res);
  res.json({ message: 'Logged out successfully' });
});

// Sign out of every device: bumping tokenVersion makes every refresh token
// issued so far invalid. Access tokens already out expire within 15 minutes.
export const logoutAll = asyncHandler(async (req: Request, res: Response) => {
  await prisma.user.update({
    where: { id: req.user!.userId },
    data: { tokenVersion: { increment: 1 } },
  });
  clearTokenCookies(res);
  res.json({ message: 'Signed out of all devices' });
});





export const refreshToken = asyncHandler(
  async (req: Request, res: Response) => {
    const token = req.cookies.refresh_token;

    if (!token) {
      throw new ApiError('No refresh token', 401);
    }

    // Verify refresh token; an invalid or expired one is a 401, not a 500
    let payload;
    try {
      payload = verifyRefreshToken(token);
    } catch {
      clearTokenCookies(res);
      throw new ApiError('Session expired. Please log in again.', 401);
    }

    // Check user still exists
    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
    });

    if (!user) {
      clearTokenCookies(res);
      throw new ApiError('User no longer exists', 401);
    }

    // Sessions revoked since this token was issued (password change or
    // "sign out of all devices")
    if (isRevoked(payload, user.tokenVersion)) {
      clearTokenCookies(res);
      throw new ApiError('Session expired. Please log in again.', 401);
    }

    // Issue new tokens
    issueSession(res, user);

    res.json({ message: 'Tokens refreshed' });
  }
);


//user profile
export const getMe = asyncHandler(async(req:Request, res:Response) => {
  
  const userId = req.user!.userId;
  if(!userId) throw new ApiError("unauthorized!", 401)

  const user = await prisma.user.findUnique({
 where: { id: userId},
    select: {
      id: true,
      name: true,
      email: true,
      avatarUrl: true,
      createdAt: true,
      password: true,
      members: {
        include: { workspace: true },
        orderBy: { joinedAt: 'asc' },
      },
    },
  })

  if(!user) throw new ApiError("User not found!", 404)

  // Never send the hash; the client only needs to know whether one exists
  // (Google-only accounts have none and can set one in settings)
  const { password, ...profile } = user

  res.status(200).json({
    message:"User fetched successfully!",
    user: { ...profile, hasPassword: Boolean(password) }
  })
  
})

// Google OAuth Login & Sign-up
export const googleAuth = asyncHandler(async (req: Request, res: Response) => {
  const { idToken, credential } = req.body;
  const token = idToken || credential;

  if (!token) {
    throw new ApiError("Google ID token is required", 400);
  }

  // Valid token for this app with a Google-verified email (accounts are matched by email)
  const google = await verifyGoogleIdToken(token);

  const email = google.email;
  const name = google.name || email.split("@")[0];
  const avatarUrl = google.picture || null;

  // 1. Check if user already exists
  let user = await prisma.user.findUnique({
    where: { email },
    include: {
      members: {
        include: { workspace: true },
        orderBy: { joinedAt: "asc" },
      },
    },
  });

  if (user) {
    // If existing user has no avatar, update it
    if (!user.avatarUrl && avatarUrl) {
      user = await prisma.user.update({
        where: { id: user.id },
        data: { avatarUrl },
        include: {
          members: {
            include: { workspace: true },
            orderBy: { joinedAt: "asc" },
          },
        },
      });
    }
  } else {
    // 2. New user -> create user (no password: they can set one later in
    //    settings) + default workspace
    const workspaceName = `${name}'s Workspace`;
    const slug = await generateUniqueSlug(workspaceName);

    const created = await prisma.$transaction(async (tx) => {
      const newUser = await tx.user.create({
        data: {
          name,
          email,
          password: null,
          avatarUrl,
        },
      });

      const newWorkspace = await tx.workspace.create({
        data: {
          name: workspaceName,
          slug,
          members: {
            create: {
              userId: newUser.id,
              role: "OWNER",
            },
          },
        },
      });

      return { newUser, newWorkspace };
    });

    user = await prisma.user.findUnique({
      where: { id: created.newUser.id },
      include: {
        members: {
          include: { workspace: true },
          orderBy: { joinedAt: "asc" },
        },
      },
    });
  }

  if (!user) {
    throw new ApiError("Failed to process Google authentication", 500);
  }

  issueSession(res, user);

  res.status(200).json({
    message: "Google authentication successful",
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      avatarUrl: user.avatarUrl,
    },
    workspace: user.members[0]?.workspace || null,
    workspaces: user.members.map((m) => ({
      ...m.workspace,
      role: m.role,
    })),
  });
});

