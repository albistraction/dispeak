"use client";

import { type FormEvent, useState } from "react";
import { api } from "../api-client";
import { Button, Field, FormError, TextInput } from "../ui";

const PASSWORD_MIN = 12;

/** "Alterar senha" de Conta e segurança: fechado é só o botão; aberto pede a senha atual. As outras sessões caem, esta continua. */
export function ChangePasswordForm({ email, onChanged }: { email: string; onChanged(): void }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const newPassword = String(data.get("newPassword") ?? "");
    if (newPassword !== String(data.get("confirmation") ?? "")) { setError("As duas senhas novas não são iguais."); return; }
    setSaving(true); setError("");
    try {
      await api<void>("/api/auth/change-password", { method: "POST", body: JSON.stringify({ currentPassword: String(data.get("currentPassword") ?? ""), newPassword }) });
      setOpen(false);
      onChanged();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Não foi possível alterar a senha."); }
    finally { setSaving(false); }
  }

  if (!open) return <Button className="w-fit" onClick={() => { setError(""); setOpen(true); }}>Alterar senha</Button>;
  return <form className="grid max-w-sm gap-4" onSubmit={save}>
    {/* para o gerenciador de senhas saber de qual conta é */}
    <input type="hidden" name="username" autoComplete="username" value={email} readOnly />
    <Field label="Senha atual"><TextInput type="password" name="currentPassword" autoComplete="current-password" required maxLength={128} /></Field>
    <Field label="Senha nova" hint={`(pelo menos ${PASSWORD_MIN} caracteres)`}><TextInput type="password" name="newPassword" autoComplete="new-password" required minLength={PASSWORD_MIN} maxLength={128} /></Field>
    <Field label="Repita a senha nova"><TextInput type="password" name="confirmation" autoComplete="new-password" required minLength={PASSWORD_MIN} maxLength={128} /></Field>
    <FormError>{error}</FormError>
    <div className="flex gap-2"><Button type="submit" variant="primary" disabled={saving}>{saving ? "Salvando…" : "Salvar senha"}</Button><Button disabled={saving} onClick={() => setOpen(false)}>Cancelar</Button></div>
  </form>;
}
