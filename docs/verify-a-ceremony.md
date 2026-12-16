# Verify a ceremony

One command checks the record of a ceremony from public data only. It works during the
ceremony and after its end. You do not need access to the machines of the organizer.

```sh
git clone https://github.com/MystenLabs/groth16-ceremony.git
cd groth16-ceremony
npm --prefix coordinator ci

NODE_OPTIONS=--max-old-space-size=65536 node coordinator/src/audit.js zklogin-v2
```

You need Node.js 22, 24, or 26, Git, and the Walrus CLI. For the closed zkLogin v2 ceremony,
use a machine with 48 GB or more of memory and 25 GB of free disk space. At its peak, the
audit used 38 GB of memory. It used 21 GB of disk space. On a server with a fast network
connection, the audit took 80 minutes.

The check of the final proving key of zkLogin v2 needs a large heap. `NODE_OPTIONS` sets the
heap limit to 64 GiB. Without it, the audit uses a limit of 16 GiB. The audit then stops
with a heap error.

The argument `zklogin-v2` is a folder of [`ceremonies/`](../ceremonies/). Its `ceremony.json`
gives the network, the ceremony object ID, and the Walrus blob ID of the phase-1 file. The
audit downloads each file from Walrus. If you have the phase-1 file already, give it with `--ptau <file>`.

On macOS, type the command. macOS can stop a command that you paste from a web page.

## What the audit checks

1. The R1CS file from Walrus and the phase-1 file are the files that the ceremony
   committed on-chain.
2. Each accepted contribution can be downloaded, and its file gives the
   `contribution_hash` that is on-chain, in the same order.
3. The latest parameters come from the R1CS file and the phase-1 file through each
   accepted contribution. The audit verifies the proof of each contribution.
4. After the ceremony is closed: the last entry is the final beacon with the on-chain
   value, and the final keys that the organizer published are equal to the derived ones.

The audit prints `audit OK so far` during the ceremony, and `audit OK` after its end.
It stops at the first check that fails and prints the reason.

During the ceremony, the first audit builds the start parameters, which is the longest
step. A later audit uses them again. Use `--fresh` to build them again and to download
each file again.

## What the audit does not show

- Circuit authenticity is assumed in this process. The audit shows that the keys belong
  to the committed R1CS file. It does not examine the circuit.
- It does not show that a contributor was honest. The result is secure if one
  contributor in the accepted chain is honest.
