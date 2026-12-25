import { cache } from "react";
import GoogleProvider from "next-auth/providers/google";
import { getServerSession, type NextAuthOptions } from "next-auth";
import { PrismaAdapter } from "@next-auth/prisma-adapter";
import { prisma } from "@/lib/db"; // your Prisma singleton

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma),
  session: { strategy: "jwt" }, // or "database" if you prefer DB sessions
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      // optional: limit to specific hosted domain
      // authorization: { params: { hd: "yourdomain.com" } },
    }),
  ],
  pages: {
    signIn: "/signin", // custom page (optional)
  },
  callbacks: {
    async jwt({ token, user, account, profile }) {
      // On first sign-in, NextAuth creates a User row via adapter. Your `role` default=USER will apply.
      // Attach role to token for easy checks
      if (user) {
        const dbUser = await prisma.user.findUnique({ where: { id: user.id } });
        if (dbUser) token.role = dbUser.role;
      }
      return token;
    },
    async session({ session, token }) {
      if (token?.sub) (session.user as any).id = token.sub;
      (session.user as any).role = token.role;
      return session;
    },
    // Optional: block non-Google logins (defense-in-depth)
    async signIn({ account }) {
      return account?.provider === "google";
    },
  },
};

// One session lookup per request: the root layout and the page both need it,
// and React's cache() lets them share the result instead of decoding twice.
export const getSession = cache(() => getServerSession(authOptions));

// The DB copy of the signed-in user's role. The JWT's role is only set at
// sign-in, so anything that gates on role reads it from here; cache() keeps it
// to one query per request even when / renders the admin page inside itself.
export const getCurrentUser = cache(async () => {
  const session = await getSession();
  const userId = (session?.user as any)?.id as string | undefined;
  if (!userId) return null;
  return prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, name: true },
  });
});

/** Throws unless the signed-in user is currently an admin. */
export async function requireAdmin() {
  const user = await getCurrentUser();
  if (user?.role !== "ADMIN") throw new Error("Unauthorized");
}
