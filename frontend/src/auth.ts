import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";

const API_URL = process.env.API_URL ?? "http://localhost:4000/api";

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    Credentials({
      credentials: { email: {}, password: {} },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) return null;
        try {
          const res = await fetch(`${API_URL}/auth/login`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: credentials.email, password: credentials.password }),
          });
          if (!res.ok) return null;
          const { data } = await res.json();
          return {
            id: data.user.id,
            name: data.user.name,
            email: data.user.email,
            accessToken: data.accessToken,
            permissions: data.user.permissions,
            roleCode: data.user.roleCode,
            branchId: data.user.branchId ?? null,
            branchName: data.user.branchName ?? null,
          };
        } catch {
          return null;
        }
      },
    }),
  ],
  session: { strategy: "jwt", maxAge: 12 * 60 * 60 },
  pages: { signIn: "/login" },
  callbacks: {
    authorized({ auth, request }) {
      const p = request.nextUrl.pathname;
      if (p.startsWith("/login") || p === "/") return true;
      return !!auth?.user;
    },
    jwt({ token, user }) {
      if (user) {
        token.uid = user.id;
        token.accessToken = user.accessToken;
        token.permissions = user.permissions;
        token.roleCode = user.roleCode;
        token.branchId = user.branchId ?? null;
        token.branchName = user.branchName ?? null;
      }
      return token;
    },
    session({ session, token }) {
      session.accessToken = token.accessToken as string;
      session.permissions = (token.permissions as string[]) ?? [];
      session.roleCode = token.roleCode as string;
      session.branchId = (token.branchId as string | null) ?? null;
      session.branchName = (token.branchName as string | null) ?? null;
      if (token.uid) session.user.id = token.uid as string;
      return session;
    },
  },
});
