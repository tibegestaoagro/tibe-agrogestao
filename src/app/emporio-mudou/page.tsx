import { redirect } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { ENDERECO_DO_EMPORIO_NOVO, emporioMudou } from "@/lib/features";
import { getSessionUser } from "@/lib/tenant-context";

export const metadata = { title: "O Meu Empório mudou de endereço" };

/** Fora do grupo (dashboard), como /trocar-senha: o menu daqui não serve a quem é só da loja. */
export default async function EmporioMudouPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!(await emporioMudou(user.tenant_id))) redirect("/emporio");

  return (
    <main className="flex min-h-screen items-center justify-center bg-superficie-afundada px-4">
      <div className="w-full max-w-md rounded-xl bg-superficie p-8 shadow-sm">
        <h1 className="text-2xl font-bold text-texto-marca">O Meu Empório mudou de endereço</h1>
        <p className="mt-2 text-texto-secundario">
          Ele agora é um sistema próprio, com tudo o que já estava lançado. Entre com o mesmo e-mail e a mesma senha.
        </p>
        <a href={ENDERECO_DO_EMPORIO_NOVO} className={buttonVariants({ className: "mt-6 w-full" })}>
          Abrir o Meu Empório
        </a>
        <p className="mt-4 break-words text-sm text-texto-secundario">
          Endereço para guardar: {ENDERECO_DO_EMPORIO_NOVO.replace("https://", "")}
        </p>
        {user.role === "OWNER" && (
          <a href="/dashboard" className="mt-4 inline-block text-sm text-texto-marca underline">
            Continuar no Tibé
          </a>
        )}
      </div>
    </main>
  );
}
