import Link from "next/link";
import { getCurrentUser, getSession } from "@/lib/auth";
import Dashboard from "./dashboard/page";
import SignIn from "./signin/page";
import Admin from "./admin/page";

export default async function Home() {
  const session = await getSession();
  if (!session) return <SignIn />;

  // Admin renders getCurrentUser() again; cache() makes that the same query.
  const user = await getCurrentUser();

  // If the user is signed in, reuse the dashboard page so the homepage shows the same content.
  if (user?.role === "ADMIN") {
    return <Admin />;
  } else if (session) {
    return <Dashboard />;
  }
  return <SignIn />;

  // return (
  //   <div className="space-y-3">
  //     <h1 className="text-3xl font-bold">Futsal Manager</h1>
  //     <p>Track matches, split costs automatically, and keep balances tidy.</p>
  //     <div className="max-w-sm mx-auto space-y-4">
  //       <button
  //         className="w-full border rounded px-3 py-2"
  //         onClick={() => signIn("google", { callbackUrl: "/" })}
  //       >
  //         Continue with Google
  //       </button>
  //     </div>
  //   </div>
  // );
}
