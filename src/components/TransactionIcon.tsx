import React, { useState } from "react";
import { getVendorLogo, getCategoryIcon } from "../utils/vendorUtils";
import { LucideIcon } from "lucide-react";

interface TransactionIconProps {
  title: string;
  category: string;
  type: "income" | "expense";
}

export const TransactionIcon: React.FC<TransactionIconProps> = ({ title, category, type }) => {
  const [logoFailed, setLogoFailed] = useState(false);
  const logo = getVendorLogo(title);
  const Icon = getCategoryIcon(category, type);

  return (
    <div className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-colors overflow-hidden ${
      type === "income" 
        ? "bg-fintech-success/10 text-fintech-success" 
        : "bg-fintech-danger/10 text-fintech-danger"
    }`}>
      {logo && !logoFailed ? (
        <img 
          src={logo} 
          alt={title} 
          className="w-full h-full object-contain p-1"
          referrerPolicy="no-referrer"
          onError={() => setLogoFailed(true)}
        />
      ) : (
        <Icon size={24} />
      )}
    </div>
  );
};
