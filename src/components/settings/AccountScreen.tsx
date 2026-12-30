import React from "react";
import { LogOut } from "lucide-react";
import { useFirebase } from "../../contexts/FirebaseContext";
import { card, Screen, secondaryButton } from "./ui";

export const AccountScreen: React.FC<{ onBack: () => void; onDelete: () => void }> = ({ onBack, onDelete }) => {
  const { user, logout } = useFirebase();
  return (
    <Screen title="Account" onBack={onBack}>
      <section className={`${card} space-y-4 p-4`}>
        {user?.email && <div><p className="text-[13px] text-fintech-muted">Signed in with Google as</p><p className="break-words text-base font-semibold">{user.email}</p></div>}
        <button onClick={() => void logout()} className={`${secondaryButton} w-full text-base`}><LogOut size={18} /> Sign out</button>
        <p className="text-[13px] text-fintech-muted">Your budget stays saved. Sign in again to see it.</p>
      </section>
      <button onClick={onDelete} className="min-h-11 px-1 text-sm text-fintech-muted underline">Delete account</button>
    </Screen>
  );
};
