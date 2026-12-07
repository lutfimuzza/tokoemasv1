import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    accessToken: string;
    permissions: string[];
    roleCode: string;
    branchId: string | null;
    branchName: string | null;
    user: { id: string } & DefaultSession["user"];
  }
  interface User {
    accessToken?: string;
    permissions?: string[];
    roleCode?: string;
    branchId?: string | null;
    branchName?: string | null;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    uid?: string;
    accessToken?: string;
    permissions?: string[];
    roleCode?: string;
    branchId?: string | null;
    branchName?: string | null;
  }
}
