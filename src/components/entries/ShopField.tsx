import React, { useId, useState } from "react";
import { field } from "./Dialog";
import { matchShops, type Shop } from "./suggest";

interface ShopFieldProps { label: string; placeholder: string; value: string; shops: Shop[]; onChange: (name: string) => void; inputRef: React.Ref<HTMLInputElement>; invalid?: boolean; errorId?: string }

/** A text field that offers the shops used before. Arrow keys and Enter pick one; any other name can be typed. */
export const ShopField: React.FC<ShopFieldProps> = ({ label, placeholder, value, shops, onChange, inputRef, invalid, errorId }) => {
  const id = useId(); const [isOpen, setIsOpen] = useState(false); const [active, setActive] = useState(-1);
  const options = isOpen && value.trim() ? matchShops(shops, value) : [];
  const pick = (name: string) => { onChange(name); setIsOpen(false); setActive(-1); };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (options.length === 0) return;
    if (event.key === "ArrowDown") setActive((active + 1) % options.length);
    else if (event.key === "ArrowUp") setActive(active <= 0 ? options.length - 1 : active - 1);
    else if (event.key === "Enter" && active >= 0) pick(options[active].name);
    else if (event.key === "Escape") setIsOpen(false);
    else return;
    event.preventDefault(); event.stopPropagation();
  };

  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm text-fintech-muted">{label}</label>
      <input
        id={id} ref={inputRef} value={value} placeholder={placeholder} autoComplete="off" autoCapitalize="words" enterKeyHint="next"
        role="combobox" aria-expanded={options.length > 0} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={options[active] ? `${id}-${active}` : undefined}
        aria-invalid={invalid || undefined} aria-describedby={invalid ? errorId : undefined}
        onChange={(event) => { onChange(event.target.value); setIsOpen(true); setActive(-1); }}
        onBlur={() => setIsOpen(false)} onKeyDown={onKeyDown} className={field}
      />
      {/* In the flow of the form, so that it is never cut off or hidden behind the keyboard. */}
      <ul id={`${id}-list`} role="listbox" aria-label={`${label} suggestions`} hidden={options.length === 0} className="mt-1 overflow-hidden rounded-xl border border-[var(--app-border)]">
        {options.map((shop, index) => (
          <li
            key={shop.key} id={`${id}-${index}`} role="option" aria-selected={index === active}
            // Keeps the focus, and with it the keyboard, in the field.
            onMouseDown={(event) => event.preventDefault()} onClick={() => pick(shop.name)}
            className={`flex min-h-11 cursor-pointer items-center justify-between gap-3 border-t border-[var(--app-border)] px-3.5 text-[15px] first:border-t-0 ${index === active ? "bg-[var(--app-hover)]" : "hover:bg-[var(--app-ghost)]"}`}
          >
            <span className="min-w-0 truncate">{shop.name}</span>
            {shop.category && <span className="max-w-[50%] shrink-0 truncate text-sm text-fintech-muted">{shop.category}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
};
