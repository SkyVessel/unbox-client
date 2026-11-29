// One-shot support tool for the Windows NeoForge Party host. No external services.
package main

import (
	"bufio"
	"bytes"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var publication = regexp.MustCompile(`Published LAN server on port ([0-9]+)\s*$`)
var javaPID = regexp.MustCompile(`-Dio\.netty\.processId: ([0-9]+) \(auto-detected\)`)

func game(r io.Reader) (pid, port int, err error) {
	scanner := bufio.NewScanner(r)
	scanner.Buffer(make([]byte, 16384), 4<<20)
	for scanner.Scan() {
		line := scanner.Text()
		if p := javaPID.FindStringSubmatch(line); p != nil {
			pid, _ = strconv.Atoi(p[1])
		}
		if p := publication.FindStringSubmatch(line); p != nil && strings.Contains(line, "IntegratedServer/]:") {
			port, _ = strconv.Atoi(p[1])
		}
		if strings.Contains(line, "]: Unpublishing integrated server (was on port ") || strings.HasSuffix(line, "]: Stopping server") {
			port = 0
		}
	}
	return pid, port, scanner.Err()
}

type socket struct {
	outbound           bool
	addr, state, owner string
	listening          bool
}

func sockets(raw string, port int) []socket {
	var result []socket
	for _, line := range strings.Split(raw, "\n") {
		f := strings.Fields(line)
		if len(f) != 5 || f[0] != "TCP" {
			continue
		}
		_, n, e := net.SplitHostPort(f[1])
		peer, remotePort, remoteErr := net.SplitHostPort(f[2])
		outbound := remoteErr == nil && remotePort == strconv.Itoa(port) && net.ParseIP(peer).IsLoopback()
		if e != nil || (n != strconv.Itoa(port) && !outbound) {
			continue
		}
		result = append(result, socket{outbound: outbound, addr: f[1], state: strings.ToValidUTF8(f[3], "localized-state"), owner: f[4], listening: strings.HasSuffix(f[2], ":0")})
	}
	return result
}

// Standard Minecraft server-list status request. The status body stays in memory.
func putVar(b *bytes.Buffer, n uint32) {
	var v [5]byte
	k := binary.PutUvarint(v[:], uint64(n))
	b.Write(v[:k])
}
func ping(dest string) error {
	c, e := net.DialTimeout("tcp", dest, 2*time.Second)
	if e != nil {
		return fmt.Errorf("TCP connect failed")
	}
	defer c.Close()
	c.SetDeadline(time.Now().Add(3 * time.Second))
	host, port, _ := net.SplitHostPort(dest)
	p, _ := strconv.Atoi(port)
	var handshake, wire bytes.Buffer
	putVar(&handshake, 0)
	putVar(&handshake, 0xffffffff)
	putVar(&handshake, uint32(len(host)))
	handshake.WriteString(host)
	handshake.Write([]byte{byte(p >> 8), byte(p), 1})
	putVar(&wire, uint32(handshake.Len()))
	wire.Write(handshake.Bytes())
	wire.Write([]byte{1, 0})
	if _, e = c.Write(wire.Bytes()); e != nil {
		return fmt.Errorf("TCP opened; status write failed")
	}
	rd := bufio.NewReader(c)
	size, e := binary.ReadUvarint(rd)
	if e != nil || size < 3 || size > 1<<20 {
		return fmt.Errorf("TCP opened; no valid status frame")
	}
	frame := make([]byte, int(size))
	if _, e = io.ReadFull(rd, frame); e != nil {
		return fmt.Errorf("TCP opened; incomplete status frame")
	}
	b := bytes.NewReader(frame)
	id, e := binary.ReadUvarint(b)
	if e != nil || id != 0 {
		return fmt.Errorf("unexpected status packet")
	}
	n, e := binary.ReadUvarint(b)
	if e != nil || n != uint64(b.Len()) {
		return fmt.Errorf("invalid status length")
	}
	var reply struct{ Version struct{ Name string } }
	if json.NewDecoder(b).Decode(&reply) != nil || reply.Version.Name == "" {
		return fmt.Errorf("invalid Minecraft status response")
	}
	return nil
}

func run(out io.Writer) error {
	log := func(s string, a ...any) {
		fmt.Fprintf(out, "%s  %s\n", time.Now().Format("15:04:05.000"), fmt.Sprintf(s, a...))
	}
	dir := filepath.Join(os.Getenv("APPDATA"), "dev.unbox.client", "profiles")
	files, _ := filepath.Glob(filepath.Join(dir, "*", "logs", "debug.log"))
	// Only use the most recent game session. An old published port can be reused.
	var path string
	var newest time.Time
	for _, p := range files {
		s, e := os.Stat(p)
		if e == nil && s.ModTime().After(newest) {
			newest = s.ModTime()
			path = p
		}
	}
	if path == "" {
		return fmt.Errorf("could not find the Unbox game debug.log")
	}
	f, e := os.Open(path)
	if e != nil {
		return fmt.Errorf("could not open the current game log")
	}
	pid, port, e := game(f)
	f.Close()
	if e != nil || pid <= 0 || port < 1 || port > 65535 {
		return fmt.Errorf("open the NeoForge world to LAN first, leave the world running, then try again")
	}
	log("Minecraft PID=%d, published port=%d", pid, port)
	sys := filepath.Join(os.Getenv("SystemRoot"), "System32")
	ps := filepath.Join(sys, "WindowsPowerShell", "v1.0", "powershell.exe")
	query := fmt.Sprintf("$n=%d; for($i=0;$i -lt 5 -and $n -gt 0;$i++){ $p=Get-CimInstance Win32_Process -Filter ('ProcessId='+$n); if(!$p){break}; Write-Output ($p.Name+' '+$p.ProcessId+' parent='+$p.ParentProcessId); $n=$p.ParentProcessId }", pid)
	tree, e := exec.Command(ps, "-NoProfile", "-NonInteractive", "-Command", query).Output()
	if e != nil {
		return fmt.Errorf("could not identify the running Java process")
	}
	proc := strings.Fields(strings.ToLower(string(tree)))
	if len(proc) < 2 || (proc[0] != "java.exe" && proc[0] != "javaw.exe") || proc[1] != strconv.Itoa(pid) {
		return fmt.Errorf("the Java process from this game log is no longer running")
	}
	for _, row := range strings.Split(strings.TrimSpace(string(tree)), "\n") {
		log("Process: %s", strings.TrimSpace(row))
	}
	provider := fmt.Sprintf("Get-NetTCPConnection -State Listen -LocalPort %d -ErrorAction Stop | ForEach-Object { Write-Output (([ipaddress]$_.LocalAddress).AddressFamily.ToString()+' pid='+$_.OwningProcess) }", port)
	table, queryErr := exec.Command(ps, "-NoProfile", "-NonInteractive", "-Command", provider).Output()
	if queryErr == nil {
		log("Windows listener provider: %s", strings.TrimSpace(string(table)))
	} else {
		log("Windows listener provider returned no result")
	}
	snapshot := func() ([]socket, error) {
		v, e := exec.Command(filepath.Join(sys, "netstat.exe"), "-ano").Output()
		if e != nil {
			return nil, e
		}
		return sockets(string(v), port), nil
	}
	rows, e := snapshot()
	if e != nil {
		return fmt.Errorf("could not read the Windows TCP table")
	}
	matched := false
	for _, s := range rows {
		if !s.listening {
			continue
		}
		host, _, _ := net.SplitHostPort(s.addr)
		ip := net.ParseIP(host)
		if ip == nil {
			continue
		}
		family := "IPv6"
		if ip.To4() != nil {
			family = "IPv4"
		}
		log("%s listener: owner PID=%s, wildcard=%t", family, s.owner, ip.IsUnspecified())
		if s.owner != strconv.Itoa(pid) {
			continue
		}
		matched = true
		if ip.IsUnspecified() {
			if family == "IPv4" {
				host = "127.0.0.1"
			} else {
				host = "::1"
			}
		}
		// Limit active probes to loopback. Report explicit interface bindings passively.
		if !net.ParseIP(host).IsLoopback() {
			log("%s has an explicit interface binding; skipped status probe", family)
			continue
		}
		if e := ping(net.JoinHostPort(host, strconv.Itoa(port))); e != nil {
			log("%s probe: %s", family, e)
		} else {
			log("%s probe: Minecraft answered the server-list request", family)
		}
	}
	if !matched {
		log("No listener matched the JVM PID and published port in netstat.")
	}
	log("NOW join from the Mac. Sampling Windows TCP states for 45 seconds (short connections may be missed).")
	last := ""
	until := time.Now().Add(45 * time.Second)
	for time.Now().Before(until) {
		rows, e := snapshot()
		if e != nil {
			return fmt.Errorf("Windows TCP sampling failed")
		}
		counts := map[string]int{}
		for _, s := range rows {
			if s.outbound && s.owner != "0" {
				counts["loopback-client-pid="+s.owner+" "+s.state]++
			} else if !s.outbound && s.owner == strconv.Itoa(pid) {
				counts["game "+s.state]++
			}
		}
		state := fmt.Sprint(counts)
		if state != last {
			log("Game sockets: %s", state)
			last = state
		}
		time.Sleep(250 * time.Millisecond)
	}
	return nil
}

func main() {
	exe, e := os.Executable()
	if e != nil {
		return
	}
	f, e := os.CreateTemp(filepath.Dir(exe), "Unbox-Party-*.txt")
	if e != nil {
		fmt.Println("Extract the tool to a writable folder first.")
		fmt.Scanln()
		return
	}
	defer f.Close()
	out := io.MultiWriter(os.Stdout, f)
	if e := run(out); e != nil {
		fmt.Fprintln(out, "Check:", e)
	}
	fmt.Println("Report:", f.Name())
	fmt.Println("Press Enter to close.")
	fmt.Scanln()
}
