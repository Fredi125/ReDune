// The player package's program (web/tools/package.ts builds it): one file that
// holds the page and its pictures, shows them in a browser window of their own,
// and stops when that window is closed.
//
// It only listens on this computer (127.0.0.1), and besides its own pages it
// gives out exactly one more thing: the player's Dune, if DNCDPRG.EXE and
// DUNE.DAT are next to it (or one folder down), so nobody has to look for them.
package main

import (
	"bufio"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"mime"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

//go:embed all:site
var embedded embed.FS

// Build is set by tools/package.ts (-X main.Build=…).
var Build = "dev"

// The page's saves belong to its address, so it must be the same every time.
const firstPort = 41992

// How long the program goes on without its page (a reload takes a moment).
const grace = 20 * time.Second

type localFile struct {
	Name     string `json:"name"`
	Size     int64  `json:"size"`
	Modified int64  `json:"modified"`
	URL      string `json:"url"`
	path     string
}

var saveName = regexp.MustCompile(`(?i)^DUNE\w{0,4}\.SAV$`)

// findDune looks for the game in dir, then in the folders directly in it.
func findDune(dir string) []localFile {
	in := func(d string) []localFile {
		list, err := os.ReadDir(d)
		if err != nil {
			return nil
		}
		var out []localFile
		exe, dat := false, false
		for _, e := range list {
			up := strings.ToUpper(e.Name())
			if up != "DNCDPRG.EXE" && up != "DUNE.DAT" && !saveName.MatchString(up) {
				continue
			}
			full := filepath.Join(d, e.Name())
			st, err := os.Stat(full)
			if err != nil || !st.Mode().IsRegular() || st.Size() == 0 {
				continue
			}
			exe = exe || up == "DNCDPRG.EXE"
			dat = dat || up == "DUNE.DAT"
			out = append(out, localFile{Name: up, Size: st.Size(), Modified: st.ModTime().UnixMilli(), path: full})
		}
		if !exe || !dat {
			return nil
		}
		for i := range out {
			out[i].URL = "local/" + strconv.Itoa(i)
		}
		return out
	}
	if found := in(dir); found != nil {
		return found
	}
	list, _ := os.ReadDir(dir)
	for _, e := range list {
		if e.IsDir() && !strings.HasPrefix(e.Name(), ".") {
			if found := in(filepath.Join(dir, e.Name())); found != nil {
				return found
			}
		}
	}
	return nil
}

// alive counts the pages that are open; quit is closed once none has been for a while.
type alive struct {
	mu    sync.Mutex
	n     int
	timer *time.Timer
	quit  chan struct{}
}

func (a *alive) add(d int) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.n += d
	if a.timer != nil {
		a.timer.Stop()
		a.timer = nil
	}
	if a.n == 0 {
		a.timer = time.AfterFunc(grace, func() {
			a.mu.Lock()
			defer a.mu.Unlock()
			if a.n == 0 {
				close(a.quit)
				a.n = -1 << 30 // once
			}
		})
	}
}

// mime types are ours: on Windows the system's own list can call .js plain text.
var types = map[string]string{
	".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
	".json": "application/json", ".wasm": "application/wasm", ".png": "image/png", ".txt": "text/plain; charset=utf-8", ".bin": "application/octet-stream",
}

func newHandler(site fs.FS, local []localFile, a *alive) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/redune", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain")
		io.WriteString(w, "redune "+Build)
	})
	mux.HandleFunc("/alive", func(w http.ResponseWriter, r *http.Request) {
		f, ok := w.(http.Flusher)
		if !ok {
			http.Error(w, "no", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-store")
		a.add(1)
		defer a.add(-1)
		io.WriteString(w, "retry: 1000\n\n")
		f.Flush()
		beat := time.NewTicker(5 * time.Second)
		defer beat.Stop()
		for {
			select {
			case <-r.Context().Done():
				return
			case <-beat.C:
				if _, err := io.WriteString(w, ":\n\n"); err != nil {
					return
				}
				f.Flush()
			}
		}
	})
	mux.HandleFunc("/local/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		what := strings.TrimPrefix(r.URL.Path, "/local/")
		if what == "index.json" {
			w.Header().Set("Content-Type", "application/json")
			if local == nil {
				io.WriteString(w, "[]")
				return
			}
			json.NewEncoder(w).Encode(local)
			return
		}
		i, err := strconv.Atoi(what)
		if err != nil || i < 0 || i >= len(local) {
			http.NotFound(w, r)
			return
		}
		f, err := os.Open(local[i].path)
		if err != nil {
			http.Error(w, "can't be read", http.StatusInternalServerError)
			return
		}
		defer f.Close()
		w.Header().Set("Content-Type", "application/octet-stream")
		http.ServeContent(w, r, "", time.Time{}, f)
	})
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if name == "" {
			name = "index.html"
		}
		b, err := fs.ReadFile(site, name)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		ct := types[path.Ext(name)]
		if ct == "" {
			ct = "application/octet-stream"
		}
		w.Header().Set("Content-Type", ct)
		// (another build at the same address must not get this one's files)
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("ETag", `"`+Build+"/"+name+`"`)
		if r.Header.Get("If-None-Match") == `"`+Build+"/"+name+`"` {
			w.WriteHeader(http.StatusNotModified)
			return
		}
		w.Header().Set("Content-Length", strconv.Itoa(len(b)))
		if r.Method != http.MethodHead {
			w.Write(b)
		}
	})
	// Only pages asked for by this computer's own address: a web page elsewhere
	// that points its name here gets nothing.
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host, _, err := net.SplitHostPort(r.Host)
		if err != nil || (host != "127.0.0.1" && host != "localhost") || (r.Method != http.MethodGet && r.Method != http.MethodHead) {
			http.Error(w, "no", http.StatusForbidden)
			return
		}
		w.Header().Set("X-Content-Type-Options", "nosniff")
		mux.ServeHTTP(w, r)
	})
}

// already asks who is on a port: "" = not one of ours.
func already(port int) string {
	c := http.Client{Timeout: 2 * time.Second}
	r, err := c.Get(fmt.Sprintf("http://127.0.0.1:%d/redune", port))
	if err != nil {
		return ""
	}
	defer r.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(r.Body, 200))
	if s := string(b); r.StatusCode == 200 && strings.HasPrefix(s, "redune ") {
		return strings.TrimPrefix(s, "redune ")
	}
	return ""
}

func exists(p string) bool { _, err := os.Stat(p); return err == nil }

// openPage shows the page: in a window of its own with Edge or Chrome, else in the usual browser.
func openPage(url string) error {
	app := []string{"--app=" + url, "--window-size=1280,1000"}
	switch runtime.GOOS {
	case "windows":
		for _, base := range []string{os.Getenv("ProgramFiles(x86)"), os.Getenv("ProgramFiles"), os.Getenv("LocalAppData")} {
			for _, rel := range []string{`Microsoft\Edge\Application\msedge.exe`, `Google\Chrome\Application\chrome.exe`} {
				if p := filepath.Join(base, rel); base != "" && exists(p) {
					if exec.Command(p, app...).Start() == nil {
						return nil
					}
				}
			}
		}
		return exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
	case "darwin":
		for _, n := range []string{"Google Chrome", "Microsoft Edge"} {
			if exists("/Applications/" + n + ".app") {
				if exec.Command("open", append([]string{"-na", n, "--args"}, app...)...).Run() == nil {
					return nil
				}
			}
		}
		return exec.Command("open", url).Run()
	default:
		for _, n := range []string{"google-chrome", "chromium", "chromium-browser", "microsoft-edge"} {
			if p, err := exec.LookPath(n); err == nil && exec.Command(p, app...).Start() == nil {
				return nil
			}
		}
		return exec.Command("xdg-open", url).Start()
	}
}

// stay keeps a message on the screen: the window closes with the program.
func stay(format string, args ...any) {
	fmt.Printf("\n  "+format+"\n\n  Press Enter to close.\n", args...)
	bufio.NewReader(os.Stdin).ReadString('\n')
	os.Exit(1)
}

func main() {
	mime.AddExtensionType(".js", "text/javascript")
	show := true
	dir := "."
	if exe, err := os.Executable(); err == nil {
		dir = filepath.Dir(exe)
	}
	for _, a := range os.Args[1:] {
		switch {
		case a == "--no-window":
			show = false
		case !strings.HasPrefix(a, "-"):
			dir = a // the folder Dune is in
		}
	}
	fmt.Printf("\n  ReDune: Dune (1992), remastered\n  %s\n\n", Build)

	var ln net.Listener
	port := firstPort
	for ; port < firstPort+8; port++ {
		if on := already(port); on == Build {
			fmt.Println("  It's already running: here's its window.")
			if show {
				openPage(fmt.Sprintf("http://127.0.0.1:%d/", port))
			}
			return
		} else if on != "" {
			stay("Another version of ReDune is running (%s).\n  Close its window, wait half a minute and start this one again.", on)
		}
		var err error
		if ln, err = net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port)); err == nil {
			break
		}
	}
	if ln == nil {
		stay("ReDune couldn't start: ports %d to %d on this computer are all taken.", firstPort, firstPort+7)
	}

	local := findDune(dir)
	if local != nil {
		fmt.Printf("  Found your Dune in %s\n\n", filepath.Dir(local[0].path))
	}
	site, err := fs.Sub(embedded, "site")
	if err != nil {
		stay("%v", err)
	}
	a := &alive{quit: make(chan struct{})}
	srv := &http.Server{Handler: newHandler(site, local, a)}
	failed := make(chan error, 1)
	go func() { failed <- srv.Serve(ln) }()

	url := fmt.Sprintf("http://127.0.0.1:%d/", port)
	fmt.Printf("  It opens in your browser. If it doesn't, go to\n  %s\n\n  Leave this window open while you play:\n  it closes by itself after the game's window.\n", url)
	if show {
		if err := openPage(url); err != nil {
			fmt.Printf("\n  (couldn't open a browser: %v)\n", err)
		}
	}
	select {
	case <-a.quit:
	case err := <-failed:
		if !errors.Is(err, http.ErrServerClosed) {
			stay("ReDune stopped: %v", err)
		}
	}
}
