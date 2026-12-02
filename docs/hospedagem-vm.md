# Hospedagem numa VM (Oracle Always Free)

Tira o servidor do Telão do PC do dono. A VM fica ligada o tempo todo, com domínio fixo (DuckDNS) e HTTPS (Caddy),
sem Cloudflare Quick Tunnel. O URL Mapping do Discord passa a ser configurado uma única vez.

O bot continua sem processo próprio (só REST) e por isso aparece offline na lista de membros. Isso é esperado.

Enquanto a VM não estiver pronta, o `npm start` no PC continua funcionando como antes. A troca acontece só no
passo 10, quando o URL Mapping passa a apontar para a VM.

## 1. Conta na Oracle Cloud

1. Crie a conta em [oracle.com/cloud/free](https://www.oracle.com/cloud/free/). Ela pede cartão só para verificação.
2. Na **Home Region**, escolha **Brazil East (São Paulo)** ou **Brazil Southeast (Vinhedo)**. Ela não pode ser trocada
   depois, e os recursos grátis só existem nela.

## 2. Criar a VM

1. Menu → **Compute → Instances → Create instance**.
2. **Image:** Canonical Ubuntu 24.04.
3. **Shape:** Ampere `VM.Standard.A1.Flex`, 2 OCPU e 12 GB de memória (o limite grátis é 4 OCPU e 24 GB no total).
4. **Networking:** deixe criar a VCN nova com sub-rede pública e marque **Assign a public IPv4 address**.
5. **Add SSH keys:** clique em **Save private key** e guarde o arquivo `.key` (por exemplo em `C:\Users\mmora\.ssh\oracle.key`).
6. **Create**. Se aparecer "Out of capacity", tente outro Availability Domain ou volte mais tarde.
7. Anote o **Public IP address** da VM.

## 3. Liberar as portas 80 e 443 na Oracle

1. Na página da VM, clique na sub-rede (Primary VNIC → Subnet) e depois na **Default Security List**.
2. **Add Ingress Rules**, duas vezes: Source CIDR `0.0.0.0/0`, IP Protocol TCP, Destination Port `80`; e o mesmo
   com a porta `443`.

O firewall de dentro da VM é liberado pelo script do passo 8.

## 4. Domínio grátis no DuckDNS

1. Entre em [duckdns.org](https://www.duckdns.org) e crie um subdomínio, por exemplo `telao-amigos`.
2. No campo **current ip**, coloque o IP público da VM e clique em **update ip**.

O domínio fica `telao-amigos.duckdns.org`. Nos próximos passos ele aparece como `SEU-DOMINIO`.

## 5. Entrar na VM

No PowerShell do PC:

```powershell
ssh -i C:\Users\mmora\.ssh\oracle.key ubuntu@IP-DA-VM
```

Se o SSH reclamar das permissões do arquivo `.key`, rode antes:

```powershell
icacls C:\Users\mmora\.ssh\oracle.key /inheritance:r /grant:r "$($env:USERNAME):R"
```

## 6. Baixar o código na VM

Dentro da VM, crie uma chave para o GitHub e mostre a parte pública:

```bash
ssh-keygen -t ed25519 -N "" -f ~/.ssh/id_ed25519
cat ~/.ssh/id_ed25519.pub
```

No GitHub, em **DiscBP → Settings → Deploy keys → Add deploy key**, cole essa linha e deixe **Allow write access**
desmarcado. Depois, na VM:

```bash
git clone -b hospedagem-vm git@github.com:kmzmath/DiscBP.git
```

Depois que a branch `hospedagem-vm` entrar na `main`, troque `-b hospedagem-vm` por `-b main`.

## 7. Levar o `.env`

No PowerShell do PC, na pasta do projeto:

```powershell
scp -i C:\Users\mmora\.ssh\oracle.key .env ubuntu@IP-DA-VM:DiscBP/.env
```

Na VM, abra com `nano ~/DiscBP/.env` e ajuste:

- `PUBLIC_URL=https://SEU-DOMINIO.duckdns.org`
- `DEV_AUTH=0` e `LAB=0`

`PORT` e `HOST` do `.env` são ignorados na VM: o serviço usa `127.0.0.1:8787` e só o Caddy fala com ele.

## 8. Instalar

Na VM:

```bash
cd ~/DiscBP
bash deploy/instalar.sh SEU-DOMINIO.duckdns.org
```

O script instala Node 24 e Caddy (só na primeira vez), libera as portas 80/443 no firewall da VM, faz o build,
cria o serviço `telao` (reinicia sozinho em queda e no boot) e confere se o servidor respondeu.

## 9. Conferir

Abra `https://SEU-DOMINIO.duckdns.org/healthz` no navegador. Deve aparecer `ok`.

## 10. Apontar o Discord para a VM

No [Developer Portal](https://discord.com/developers/applications), em **Activities → URL Mappings**, troque o
TARGET de `/` para `SEU-DOMINIO.duckdns.org`. A partir daqui a Activity usa a VM e o `npm start` do PC deixa de ser
usado. Para voltar ao PC, rode `npm start` e coloque de novo o hostname do `trycloudflare.com` no mapping.

Teste numa call: abrir o Telão, entrar, transmitir e assistir.

## Uso no dia a dia

| O que | Comando na VM |
|---|---|
| Atualizar o código | `cd ~/DiscBP && git pull && bash deploy/instalar.sh SEU-DOMINIO.duckdns.org` |
| Ver logs ao vivo | `journalctl -u telao -f` |
| Reiniciar | `sudo systemctl restart telao` |
| Estado | `systemctl status telao` |
| Mudar o `.env` | `nano ~/DiscBP/.env` e depois `sudo systemctl restart telao` |

## Cuidados

- **Banda:** a saída grátis é de 10 TB por mês. Uma sessão de 2 h com 10 espectadores usa uns 40 GB.
- **VM ociosa:** a Oracle pode recuperar VMs Always Free com uso muito baixo por 7 dias. Converter a conta para
  Pay As You Go evita isso e continua grátis dentro dos limites, mas aí cobranças passam a ser possíveis se
  algo sair do limite grátis.
- **IP:** o IP público só muda se a VM for apagada. Se mudar, atualize no DuckDNS.
- **Latência:** antes o transmissor no PC do dono falava com o servidor na mesma máquina. Agora todo mundo passa
  pela VM. Ainda não medido.
