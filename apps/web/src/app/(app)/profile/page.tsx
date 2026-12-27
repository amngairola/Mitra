import type { Metadata } from "next";
import { ProfileView } from "@/components/features/profile/profile-view";

export const metadata: Metadata = {
  title: "Career Profile",
};

export default function ProfilePage() {
  return <ProfileView />;
}
