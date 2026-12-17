// Forbindelse til PLCSIM Advanced via Runtime API.
//
// Simulatoren læser kun det, der findes i grundprogrammet, så det virker med
// alle programmer, der er bygget oven på det:
//  - MC_MOVELINEARABSOLUTE_DB (mål, Busy/Active/Done, RemainingDistance) -> pennens position
//  - MC_MOVEJOG_DB* og MC_HOME_DB* -> jog og homing pr. akse
//  - HMI_Servo_Data (Go, XYZPOS, statusbits)
// Akserne skal køre i simuleringstilstand ("Activate simulation" på hver akse).
//
// Koden der bruger Siemens' API bygges kun, når start.bat finder API'et (PLCSIM defineret).

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Text;
using System.Threading;
#if PLCSIM
using Siemens.Simatic.Simulation.Runtime;
#endif

#pragma warning disable 649, 414 // felter bruges kun, når PLCSIM er med i bygningen
namespace XYZSimulator
{
    class PlcConfig
    {
        public string Instans = "XYZ";
        public int PeriodeMs = 10;
        public string Bev = "MC_MOVELINEARABSOLUTE_DB";
        public string[] Jog = { "MC_MOVEJOG_DB", "MC_MOVEJOG_DB_1", "MC_MOVEJOG_DB_2" };
        public string[] Home = { "MC_HOME_DB", "MC_HOME_DB_1", "MC_HOME_DB_2" };
        public string[] Power = { "MC_POWER_DB", "MC_POWER_DB_1", "MC_POWER_DB_2" };
        public string[] AkseStatus = { "HMI_Servo_Data.StatusWord_1_Bits_X", "HMI_Servo_Data.StatusWord_1_Bits_Y", "HMI_Servo_Data.StatusWord_1_Bits_Z" };
        public string MaalXYZ = "HMI_Servo_Data.XYZPOS";
        public string Go = "HMI_Servo_Data.Go";
        public string OnPos = "HMI_Servo_Data.StatusWord_1_Bits_XYZ[6]";
        public string KinFejl = "HMI_Servo_Data.StatusWord_1_Bits_XYZ[1]";
        public double[] Start = { 0, 0, 0 };
        public List<string> KnapTags = new List<string>();
        public HashSet<string> Skrivbare = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        public static PlcConfig Load(string settingsText)
        {
            PlcConfig c = new PlcConfig();
            Dictionary<string, object> root;
            try { root = Json.ParseObject(settingsText); }
            catch (Exception) { return c; }
            Dictionary<string, object> f = Json.Obj(root, "forbindelse");
            if (f == null) return c;
            c.Instans = Json.Str(f, "plcsimInstans", c.Instans);
            c.PeriodeMs = (int)Math.Max(2, Math.Min(100, Json.Num(f, "opdateringMs", c.PeriodeMs)));
            Dictionary<string, object> t = Json.Obj(f, "tags");
            if (t != null)
            {
                c.Bev = Json.Str(t, "bevaegelse", c.Bev);
                List<string> l;
                l = Json.StrList(t, "jog"); if (l.Count == 3) c.Jog = l.ToArray();
                l = Json.StrList(t, "home"); if (l.Count == 3) c.Home = l.ToArray();
                l = Json.StrList(t, "power"); if (l.Count == 3) c.Power = l.ToArray();
                l = Json.StrList(t, "akseStatus"); if (l.Count == 3) c.AkseStatus = l.ToArray();
                c.MaalXYZ = Json.Str(t, "maalXYZ", c.MaalXYZ);
                c.Go = Json.Str(t, "go", c.Go);
                c.OnPos = Json.Str(t, "onPos", c.OnPos);
                c.KinFejl = Json.Str(t, "kinematikFejl", c.KinFejl);
            }
            List<string> sp = Json.StrList(f, "startPosition");
            if (sp.Count == 3)
                for (int i = 0; i < 3; i++) double.TryParse(sp[i], NumberStyles.Float, CultureInfo.InvariantCulture, out c.Start[i]);
            foreach (Dictionary<string, object> k in Json.ObjList(f, "knapper"))
            {
                foreach (string tag in Json.StrList(k, "tag"))
                {
                    if (!c.Skrivbare.Contains(tag)) { c.Skrivbare.Add(tag); c.KnapTags.Add(tag); }
                }
            }
            return c;
        }
    }

    class Sample { public long Seq; public double X, Y, Z; }

    class WriteReq { public string[] Tags; public object Value; public int PulseMs; }

    static class PlcLink
    {
        static readonly object Lk = new object();
        static Thread thread;
        public static string SettingsPath;

        // ---- Tilstand, som browseren får ----
        static string status = "starter";
        static string tekst = "Forbinder til PLCSIM Advanced ...";
        static string cpu = "";
        static double[] pos = { 0, 0, 0 };
        static double[] maal = { 0, 0, 0 };
        static double speed;
        static bool go, onPos, kinFejl, bevAktiv;
        static bool[] aEn = new bool[3], aFejl = new bool[3], aHomed = new bool[3];
        static string fase = "starter";
        static string tjekJson = "[]";      // fejlfinding til browseren
        static string tagsJson = "[]";      // alle variabler i det loadede program (til "+ Tilføj")
        static int mitVer;                  // tælles op, når "Mit program" skal hentes igen
        static volatile bool mitAendret;    // "Mit program" er gemt: byg signalerne igen
        static Dictionary<string, string> knapVaerdier = new Dictionary<string, string>();
        static List<string> mangler = new List<string>();
        static readonly List<Sample> samples = new List<Sample>();
        static long seq;
        static double loopRate, loopMaxGap;
        static readonly Queue<WriteReq> writes = new Queue<WriteReq>();
        static PlcConfig cfg = new PlcConfig();

        static void Ensure()
        {
            lock (Lk)
            {
                if (thread != null) return;
                thread = new Thread(Loop);
                thread.IsBackground = true;
                thread.Priority = ThreadPriority.Highest; // nye mål står kun 1-3 ms i PLC'en
                // Hele broen får høj prioritet i Windows, så 3D-visningen i browseren ikke skubber den til side.
                try { System.Diagnostics.Process.GetCurrentProcess().PriorityClass = System.Diagnostics.ProcessPriorityClass.High; } catch (Exception) { }
                try { System.Runtime.GCSettings.LatencyMode = System.Runtime.GCLatencyMode.SustainedLowLatency; } catch (Exception) { }
                thread.Name = "PLCSIM";
                thread.Start();
            }
        }

        public static string StateJson(long since)
        {
            Ensure();
            StringBuilder sb = new StringBuilder(4096);
            lock (Lk)
            {
                sb.Append("{\"status\":").Append(Json.Q(status));
                sb.Append(",\"tekst\":").Append(Json.Q(tekst));
                sb.Append(",\"cpu\":").Append(Json.Q(cpu));
                sb.Append(",\"fase\":").Append(Json.Q(fase));
                sb.Append(",\"pos\":[").Append(Json.N(pos[0])).Append(',').Append(Json.N(pos[1])).Append(',').Append(Json.N(pos[2])).Append(']');
                sb.Append(",\"maal\":[").Append(Json.N(maal[0])).Append(',').Append(Json.N(maal[1])).Append(',').Append(Json.N(maal[2])).Append(']');
                sb.Append(",\"v\":").Append(Json.N(speed));
                sb.Append(",\"go\":").Append(Json.B(go));
                sb.Append(",\"onPos\":").Append(Json.B(onPos));
                sb.Append(",\"kinFejl\":").Append(Json.B(kinFejl));
                sb.Append(",\"koerer\":").Append(Json.B(bevAktiv));
                sb.Append(",\"laesPrSek\":").Append(Json.N(Math.Round(loopRate)));
                sb.Append(",\"maxPauseMs\":").Append(Json.N(Math.Round(loopMaxGap * 10000) / 10));
                sb.Append(",\"akser\":[");
                for (int i = 0; i < 3; i++)
                {
                    if (i > 0) sb.Append(',');
                    sb.Append("{\"en\":").Append(Json.B(aEn[i])).Append(",\"fejl\":").Append(Json.B(aFejl[i])).Append(",\"homed\":").Append(Json.B(aHomed[i])).Append('}');
                }
                sb.Append("],\"tjek\":").Append(tjekJson);
                sb.Append(",\"mitVer\":").Append(mitVer);
                sb.Append(",\"vaerdier\":{");
                bool first = true;
                foreach (KeyValuePair<string, string> kv in knapVaerdier)
                {
                    if (!first) sb.Append(',');
                    first = false;
                    sb.Append(Json.Q(kv.Key)).Append(':').Append(kv.Value);
                }
                sb.Append("},\"mangler\":[");
                for (int i = 0; i < mangler.Count; i++) { if (i > 0) sb.Append(','); sb.Append(Json.Q(mangler[i])); }
                sb.Append("],\"seq\":").Append(seq);
                // Punkter siden "since" (så stregen bliver præcis, selv om browseren spørger sjældnere)
                bool reset = samples.Count > 0 && since < samples[0].Seq - 1;
                sb.Append(",\"nulstil\":").Append(Json.B(reset || since <= 0));
                sb.Append(",\"punkter\":[");
                first = true;
                if (!reset && since > 0)
                {
                    foreach (Sample s in samples)
                    {
                        if (s.Seq <= since) continue;
                        if (!first) sb.Append(',');
                        first = false;
                        sb.Append('[').Append(Json.N(s.X)).Append(',').Append(Json.N(s.Y)).Append(',').Append(Json.N(s.Z)).Append(']');
                    }
                }
                sb.Append("]}");
            }
            return sb.ToString();
        }

        // Returnerer null hvis OK, ellers en fejltekst.
        public static string Write(Dictionary<string, object> req)
        {
            Ensure();
            List<string> tags = Json.StrList(req, "tag");
            object value;
            if (tags.Count == 0 || !req.TryGetValue("vaerdi", out value)) return "Mangler tag eller vaerdi";
            lock (Lk)
            {
                HashSet<string> mine = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (Felt f in MitProgram.AktiveFelter()) if (f.Type != "visning") mine.Add(f.Tag);
                foreach (string t in tags)
                    if (!cfg.Skrivbare.Contains(t) && !mine.Contains(t)) return "Variablen " + t + " er ikke en knap i panelet";
                WriteReq w = new WriteReq();
                w.Tags = tags.ToArray();
                w.Value = value;
                w.PulseMs = (int)Json.Num(req, "puls", 0);
                writes.Enqueue(w);
            }
            return null;
        }

        public static string TagsJson() { Ensure(); lock (Lk) { return tagsJson; } }

        public static string MitJson()
        {
            Ensure();
            return MitProgram.Json_();
        }

        public static string SaveMit(Dictionary<string, object> req)
        {
            Ensure();
            string err = MitProgram.Save(req);
            if (err == null) { mitAendret = true; lock (Lk) { mitVer++; } }
            return err;
        }

        // Præcis pause på ca. 1 ms. Thread.Sleep(1) kan vare 15 ms i Windows, og så misser
        // broen nye mål. Bruger en højopløsnings-timer (Windows 10 1803+), ellers Sleep(1).
        [System.Runtime.InteropServices.DllImport("kernel32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
        static extern IntPtr CreateWaitableTimerExW(IntPtr attr, string name, uint flags, uint access);
        [System.Runtime.InteropServices.DllImport("kernel32.dll")]
        static extern bool SetWaitableTimer(IntPtr h, ref long due, int period, IntPtr cb, IntPtr arg, bool resume);
        [System.Runtime.InteropServices.DllImport("kernel32.dll")]
        static extern uint WaitForSingleObject(IntPtr h, uint ms);
        static IntPtr hiResTimer = IntPtr.Zero;
        static bool hiResTried;

        static void ShortWait()
        {
            if (!hiResTried)
            {
                hiResTried = true;
                try { hiResTimer = CreateWaitableTimerExW(IntPtr.Zero, null, 0x2 /* HIGH_RESOLUTION */, 0x1F0003); }
                catch (Exception) { hiResTimer = IntPtr.Zero; }
            }
            if (hiResTimer != IntPtr.Zero)
            {
                long due = -5000; // 0,5 ms (relativ, i 100 ns)
                if (SetWaitableTimer(hiResTimer, ref due, 0, IntPtr.Zero, IntPtr.Zero, false))
                {
                    WaitForSingleObject(hiResTimer, 20);
                    return;
                }
            }
            Thread.Sleep(1);
        }

        static void SetStatus(string s, string t) { SetStatus(s, t, null); }

        // fase: hvor langt opstarten er nået (bruges af "Kom i gang"-guiden):
        // mangler-api, ingen-plcsim, ingen-instans, intet-program, forbundet
        static void SetStatus(string s, string t, string f)
        {
            lock (Lk) { status = s; tekst = t; if (f != null) fase = f; }
        }

        static string ReadSettings()
        {
            try { return File.ReadAllText(SettingsPath, Encoding.UTF8); } catch (Exception) { return ""; }
        }

        static void Loop()
        {
#if PLCSIM
            PlcSim sim = new PlcSim();
            DateTime settingsTime = DateTime.MinValue;
            int lastMitCheck = 0;
            MitProgram.Reload();
            while (true)
            {
                try
                {
                    DateTime t = File.Exists(SettingsPath) ? File.GetLastWriteTimeUtc(SettingsPath) : DateTime.MinValue;
                    if (t != settingsTime)
                    {
                        settingsTime = t;
                        PlcConfig c = PlcConfig.Load(ReadSettings());
                        lock (Lk) { cfg = c; }
                        sim.Configure(c);
                    }
                    if (mitAendret || (Environment.TickCount - lastMitCheck > 500 && MitProgram.Reload()))
                    {
                        mitAendret = false;
                        sim.Configure(cfg); // byg signalerne igen med de nye felter
                    }
                    if (Environment.TickCount - lastMitCheck > 500) lastMitCheck = Environment.TickCount;
                    int wait = sim.Step();
                    if (wait <= 0) Thread.Yield(); // maskinen kører: læs igen med det samme
                    else if (wait == 1) ShortWait();
                    else Thread.Sleep(wait);
                }
                catch (Exception ex)
                {
                    SetStatus("fejl", "Fejl i forbindelsen: " + ex.Message);
                    sim.Drop();
                    Thread.Sleep(1500);
                }
            }
#else
            lock (Lk) { cfg = PlcConfig.Load(ReadSettings()); }
            SetStatus("mangler-api", "PLCSIM Advanced er ikke installeret på denne PC (fandt ikke Runtime API'et, da start.bat byggede broen). Demo-tilstand virker stadig.", "mangler-api");
#endif
        }

#if PLCSIM
        // ================= Selve forbindelsen =================
        [System.Runtime.InteropServices.DllImport("winmm.dll")]
        static extern uint timeBeginPeriod(uint ms);

        class SigSet
        {
            public SDataValueByName[] Arr = new SDataValueByName[0];
            public readonly Dictionary<string, int> Idx = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        }

        // Et øjebliksbillede af bevægelsesblokken (MC_MoveLinearAbsolute).
        class Snap
        {
            public double T;                 // tid (s)
            public double[] P = new double[3];
            public bool Exec, Busy, Active, Done, Aborted, Err;
            public double Rem, Vel;
        }

        // Egen læsetråd med egen forbindelse til instansen. Den læser kun bevægelsesblokken,
        // så tæt som muligt, og noterer hver ændring. Dit program kan vise et nyt mål i kun
        // ½-3 ms; en tråd, der også laver alt det andet, når ikke altid at se det.
        class Sampler
        {
            readonly IInstance inst;
            SDataValueByName[] arr;
            readonly Stopwatch clock;
            public readonly System.Collections.Concurrent.ConcurrentQueue<Snap> Q = new System.Collections.Concurrent.ConcurrentQueue<Snap>();
            volatile bool stop;
            public volatile bool Dead;
            public volatile string DeadReason;
            Thread th;
            double hotUntil;

            public Sampler(string instName, string bev, Stopwatch clock)
            {
                this.clock = clock;
                inst = SimulationRuntimeManager.CreateInterface(instName);
                inst.UpdateTagList();
                string b = bev + ".";
                string[] names = { b + "Position[1]", b + "Position[2]", b + "Position[3]", b + "Execute", b + "Busy", b + "Active", b + "Done", b + "CommandAborted", b + "Error", b + "RemainingDistance", b + "Velocity" };
                arr = new SDataValueByName[names.Length];
                for (int i = 0; i < names.Length; i++) { arr[i] = new SDataValueByName(); arr[i].Name = names[i]; }
                th = new Thread(Run);
                th.IsBackground = true;
                th.Priority = ThreadPriority.Highest;
                th.Start();
            }

            public void Stop()
            {
                stop = true;
                IDisposable d = inst as IDisposable;
                if (d != null) { try { d.Dispose(); } catch (Exception) { } }
            }

            double V(int i, double def)
            {
                if (arr[i].ErrorCode != ERuntimeErrorCode.OK) return def;
                return PlcSim.ToDouble(arr[i].DataValue);
            }

            void Run()
            {
                Snap last = null;
                try
                {
                    while (!stop)
                    {
                        inst.ReadSignals(ref arr);
                        double t = clock.Elapsed.TotalSeconds;
                        Snap s = new Snap();
                        s.T = t;
                        for (int i = 0; i < 3; i++) s.P[i] = V(i, double.NaN);
                        s.Exec = V(3, 0) != 0; s.Busy = V(4, 0) != 0; s.Active = V(5, 0) != 0; s.Done = V(6, 0) != 0;
                        s.Aborted = V(7, 0) != 0; s.Err = V(8, 0) != 0; s.Rem = V(9, -1); s.Vel = V(10, 100);
                        // Gem kun, når noget andet end RemainingDistance har ændret sig (eller ca. hvert 2. ms).
                        bool diff = last == null || s.Exec != last.Exec || s.Busy != last.Busy || s.Active != last.Active || s.Done != last.Done
                            || s.Aborted != last.Aborted || s.Err != last.Err || s.P[0] != last.P[0] || s.P[1] != last.P[1] || s.P[2] != last.P[2]
                            || (s.Rem != last.Rem && t - last.T >= 0.002);
                        if (diff) { Q.Enqueue(s); last = s; }
                        if (s.Exec || s.Busy) hotUntil = t + 3;
                        if (t < hotUntil) Thread.Yield(); // maskinen kører: læs igen med det samme
                        else ShortWait();
                    }
                }
                catch (Exception ex)
                {
                    if (!stop) { DeadReason = ex.Message; Dead = true; }
                }
            }
        }

        class PlcSim
        {
            PlcConfig c = new PlcConfig();
            bool configured;
            IInstance inst;
            string instName;
            Sampler sampler;
            Snap lastSnap;
            SigSet fast, mid, slow;       // bevægelsesblok (hver runde), jog/home (hver 4. ms), status/knapper
            bool built;
            Dictionary<string, EPrimitiveDataType> types = new Dictionary<string, EPrimitiveDataType>(StringComparer.OrdinalIgnoreCase);
            readonly Stopwatch clock = Stopwatch.StartNew();
            double lastT, lastSlowT;
            int tick;
            DateTime nextTry = DateTime.MinValue;
            readonly List<KeyValuePair<double, WriteReq>> pulses = new List<KeyValuePair<double, WriteReq>>();

            // ---- Positionsberegning ----
            // PLC'en stiller MC_MoveLinearAbsolute-jobs i kø (BufferMode 1). Instans-DB'en viser kun det nyeste.
            // Derfor fanges hvert nyt mål, når det sendes, og de ældre jobs i køen køres af en lille model
            // (trapez-profil). Det nyeste job følges præcist med RemainingDistance, når det er aktivt.
            double[] cur = { 0, 0, 0 };
            readonly List<double[]> queue = new List<double[]>(); // mål i rækkefølge; sidste = nyeste
            double[] lastTarget;          // sidst registrerede mål
            bool newestActive;            // nyeste job er aktivt (RemainingDistance gælder)
            double[] newestStart;         // startpunkt for nyeste job (= forrige mål)
            double segV;                  // modellens fart på nuværende segment
            bool wasBusy;
            bool[] homeDoneOld = new bool[3];
            double[] lastSamplePos = { double.NaN, double.NaN, double.NaN };
            double vFilt;
            double lastHotT = -10;        // sidste gang der var bevægelse (så læses der uden pause)
            int loops; double loopT0;
            double lastMidT = -10;
            double lastLoopT, maxGap;
            List<string> visTags = new List<string>();
            double[] enableSince = { -1, -1, -1 };
            double[] prevPos = { 0, 0, 0 };

            public PlcSim() { try { timeBeginPeriod(1); } catch (Exception) { } }

            public void Configure(PlcConfig nc)
            {
                c = nc;
                if (!configured) { cur = (double[])nc.Start.Clone(); configured = true; }
                built = false;
            }

            public void Drop()
            {
                if (sampler != null) { sampler.Stop(); sampler = null; }
                IDisposable d = inst as IDisposable;
                inst = null;
                built = false;
                if (d != null) { try { d.Dispose(); } catch (Exception) { } }
            }

            public int Step()
            {
                if (inst == null)
                {
                    if (DateTime.Now < nextTry) return 200;
                    nextTry = DateTime.Now.AddSeconds(2);
                    Connect();
                    if (inst == null) return 200;
                }
                if (!built || inst.WaitForOnSoftwareConfigurationChangedEvent(0)) BuildSignals();
                if (!built) return 500;

                tick++;
                double now = clock.Elapsed.TotalSeconds;
                if (tick % 200 == 1)
                {
                    EOperatingState os = inst.OperatingState;
                    lock (Lk) { cpu = os.ToString(); }
                }
                DoWrites(now);
                bool bevFindes = Has(c.Bev + ".Position[1]") && Has(c.Bev + ".RemainingDistance");
                if (bevFindes && (sampler == null || sampler.Dead))
                {
                    string why = sampler != null ? sampler.DeadReason : null;
                    if (sampler != null) { sampler.Stop(); sampler = null; }
                    if (why != null) throw new Exception("læsetråden stoppede: " + why);
                    sampler = new Sampler(instName, c.Bev, clock);
                }
                if (mid.Arr.Length > 0 && now - lastMidT >= 0.004) { inst.ReadSignals(ref mid.Arr); lastMidT = now; }
                bool slowNow = now - lastSlowT >= c.PeriodeMs / 1000.0;
                if (slowNow && slow.Arr.Length > 0) inst.ReadSignals(ref slow.Arr);

                // Gennemgå hver ændring, læsetråden har set, i rækkefølge.
                Snap sn;
                int n = 0;
                while (sampler != null && sampler.Q.TryDequeue(out sn)) { RunSnap(sn); n++; }
                if (n == 0 && lastSnap != null)
                {
                    // Intet nyt: kør modellen frem til nu med det seneste billede.
                    Snap s2 = new Snap();
                    s2.T = now; s2.P = lastSnap.P; s2.Exec = lastSnap.Exec; s2.Busy = lastSnap.Busy; s2.Active = lastSnap.Active;
                    s2.Done = lastSnap.Done; s2.Aborted = lastSnap.Aborted; s2.Err = lastSnap.Err; s2.Rem = lastSnap.Rem; s2.Vel = lastSnap.Vel;
                    RunSnap(s2);
                }
                loops++;
                double gap = now - lastLoopT; lastLoopT = now;
                if (gap > maxGap) maxGap = gap;
                if (now - loopT0 >= 2) { lock (Lk) { loopRate = loops / (now - loopT0); loopMaxGap = maxGap; } loops = 0; loopT0 = now; maxGap = 0; }
                if (slowNow) { lastSlowT = now; Publish(); }
                // Læsetråden fanger alle mål; her er ca. 1 ms nok.
                return 1;
            }

            void Connect()
            {
                bool avail;
                try { avail = SimulationRuntimeManager.IsRuntimeManagerAvailable; }
                catch (Exception) { avail = false; }
                if (!avail)
                {
                    SetStatus("venter", "PLCSIM Advanced kører ikke. Start \"S7-PLCSIM Advanced\" og en instans med navnet \"" + c.Instans + "\".", "ingen-plcsim");
                    return;
                }
                SInstanceInfo[] infos = SimulationRuntimeManager.RegisteredInstanceInfo;
                string found = null;
                List<string> names = new List<string>();
                foreach (SInstanceInfo i in infos)
                {
                    names.Add(i.Name);
                    if (string.Equals(i.Name, c.Instans, StringComparison.OrdinalIgnoreCase)) found = i.Name;
                }
                if (found == null)
                {
                    SetStatus("venter", names.Count == 0
                        ? "PLCSIM Advanced kører, men der er ingen instans. Opret en med navnet \"" + c.Instans + "\" og tryk Start."
                        : "Fandt ikke instansen \"" + c.Instans + "\". Fundet: " + string.Join(", ", names.ToArray()) + ". Ret \"plcsimInstans\" i settings.json eller omdøb instansen.", "ingen-instans");
                    return;
                }
                inst = SimulationRuntimeManager.CreateInterface(found);
                instName = found;
                try { inst.RegisterOnSoftwareConfigurationChangedEvent(); } catch (Exception) { }
                built = false;
                Console.WriteLine("PLCSIM: forbundet til instansen \"" + found + "\".");
            }

            static void Want(List<string> list, HashSet<string> seen, string name)
            {
                if (string.IsNullOrEmpty(name) || seen.Contains(name)) return;
                seen.Add(name);
                list.Add(name);
            }

            // Grundprogrammets/TIA's interne ting, som ingen har brug for som knap.
            static bool Intern(string n)
            {
                return n.StartsWith("MC_", StringComparison.OrdinalIgnoreCase)
                    || n.StartsWith("PositioningAxis", StringComparison.OrdinalIgnoreCase)
                    || n.StartsWith("Kinematics", StringComparison.OrdinalIgnoreCase)
                    || n.StartsWith("\"", StringComparison.Ordinal)
                    || n.IndexOf("_Interface_Address", StringComparison.OrdinalIgnoreCase) >= 0
                    || n.StartsWith("Clock_", StringComparison.OrdinalIgnoreCase);
            }
            static string Top(string n)
            {
                int i = n.IndexOfAny(new[] { '.', '[' });
                return i > 0 ? n.Substring(0, i) : n;
            }

            SigSet Make(List<string> names, List<string> miss)
            {
                SigSet s = new SigSet();
                List<SDataValueByName> ok = new List<SDataValueByName>();
                foreach (string n in names)
                {
                    EPrimitiveDataType pt;
                    if (types.TryGetValue(n, out pt) && pt != EPrimitiveDataType.Struct)
                    {
                        SDataValueByName v = new SDataValueByName();
                        v.Name = n;
                        s.Idx[n] = ok.Count;
                        ok.Add(v);
                    }
                    else miss.Add(n);
                }
                s.Arr = ok.ToArray();
                return s;
            }

            void BuildSignals()
            {
                if (sampler != null) { sampler.Stop(); sampler = null; } // tags kan være ændret (ny download)
                built = false;
                inst.UpdateTagList();
                Dictionary<string, EPrimitiveDataType> ty = new Dictionary<string, EPrimitiveDataType>(StringComparer.OrdinalIgnoreCase);
                foreach (STagInfo ti in inst.TagInfos) ty[ti.Name] = ti.PrimitiveDataType;
                types = ty;
                if (ty.Count == 0)
                {
                    SetStatus("venter", "Instansen \"" + c.Instans + "\" kører, men der er ikke loadet noget program. Load jeres projekt fra TIA (Download to device, interface PLCSIM).", "intet-program");
                    lock (Lk) { mangler = new List<string>(); }
                    return;
                }

                // Bevægelsesblokken: brug navnet fra settings, ellers find den ud fra indholdet
                // (en MC_MoveLinearAbsolute-instans har CoordSystem, Position[1] og RemainingDistance).
                if (!ty.ContainsKey(c.Bev + ".RemainingDistance"))
                {
                    foreach (string k in ty.Keys)
                    {
                        if (!k.EndsWith(".CoordSystem", StringComparison.OrdinalIgnoreCase)) continue;
                        string pre = k.Substring(0, k.Length - ".CoordSystem".Length);
                        if (ty.ContainsKey(pre + ".RemainingDistance") && ty.ContainsKey(pre + ".Position[1]"))
                        {
                            Console.WriteLine("PLCSIM: bruger " + pre + " som bevægelsesblok.");
                            c.Bev = pre;
                            break;
                        }
                    }
                }

                // Variabelliste til "+ Tilføj" (uden grundprogrammets interne blokke)
                StringBuilder tj = new StringBuilder("[");
                List<string> userTop = new List<string>();
                HashSet<string> topSeen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                HashSet<string> alle = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                List<string> navne = new List<string>(ty.Keys);
                navne.Sort(StringComparer.OrdinalIgnoreCase);
                bool firstTag = true;
                foreach (string n in navne)
                {
                    alle.Add(n);
                    EPrimitiveDataType pt = ty[n];
                    if (pt == EPrimitiveDataType.Struct) continue;
                    if (Intern(n)) continue;
                    if (!firstTag) tj.Append(',');
                    firstTag = false;
                    tj.Append('[').Append(Json.Q(n)).Append(',').Append(Json.Q(pt.ToString())).Append(']');
                    string top = Top(n);
                    if (!top.StartsWith("HMI_Servo_Data", StringComparison.OrdinalIgnoreCase) && topSeen.Add(top) && n.Contains(".")) userTop.Add(top);
                }
                tj.Append(']');
                MitProgram.Choose(alle, userTop);
                List<Felt> felter = MitProgram.AktiveFelter();
                lock (Lk) { tagsJson = tj.ToString(); mitVer++; }

                HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                List<string> f = new List<string>(), md = new List<string>(), sl = new List<string>();
                string b = c.Bev + ".";
                foreach (string n in new[] { "Execute", "Position[1]", "Position[2]", "Position[3]", "Velocity", "Busy", "Active", "Done", "CommandAborted", "Error", "RemainingDistance" })
                    Want(f, seen, b + n);
                for (int a = 0; a < 3; a++)
                {
                    foreach (string n in new[] { "Busy", "JogForward", "JogBackward", "Velocity", "CommandAborted" }) Want(md, seen, c.Jog[a] + "." + n);
                    foreach (string n in new[] { "Done", "Position" }) Want(md, seen, c.Home[a] + "." + n);
                }
                for (int i = 1; i <= 3; i++) Want(sl, seen, c.MaalXYZ + "[" + i + "]");
                Want(sl, seen, c.Go); Want(sl, seen, c.OnPos); Want(sl, seen, c.KinFejl);
                for (int a = 0; a < 3; a++)
                {
                    Want(sl, seen, c.AkseStatus[a] + "[0]"); Want(sl, seen, c.AkseStatus[a] + "[1]"); Want(sl, seen, c.AkseStatus[a] + "[5]");
                }
                for (int a = 0; a < 3; a++)
                    foreach (string n in new[] { "Enable", "Status", "Error", "ErrorId" }) Want(sl, seen, c.Power[a] + "." + n);
                foreach (string k in c.KnapTags) Want(sl, seen, k);
                List<string> felTags = new List<string>();
                foreach (Felt fe in felter) { Want(sl, seen, fe.Tag); felTags.Add(fe.Tag); }
                visTags = felTags;

                List<string> miss = new List<string>();
                fast = Make(f, miss);
                mid = Make(md, miss);
                slow = Make(sl, miss);
                lock (Lk) { mangler = miss; }
                built = true;

                bool bevOk = Has(b + "RemainingDistance") && Has(b + "Position[1]");
                if (bevOk) SetStatus("ok", "Forbundet til \"" + c.Instans + "\".", "forbundet");
                else SetStatus("tags", "Forbundet, men fandt ikke grundprogrammets bevægelsesblok (MC_MoveLinearAbsolute) i programmet. Er programmet bygget på grundprogrammet?", "forbundet");
                Console.WriteLine("PLCSIM: " + (fast.Arr.Length + mid.Arr.Length + slow.Arr.Length) + " signaler, " + miss.Count + " mangler.");
            }

            bool Find(string n, out SDataValueByName v)
            {
                int i;
                v = new SDataValueByName();
                if (n == null) return false;
                if (fast != null && fast.Idx.TryGetValue(n, out i)) { v = fast.Arr[i]; return v.ErrorCode == ERuntimeErrorCode.OK; }
                if (mid != null && mid.Idx.TryGetValue(n, out i)) { v = mid.Arr[i]; return v.ErrorCode == ERuntimeErrorCode.OK; }
                if (slow != null && slow.Idx.TryGetValue(n, out i)) { v = slow.Arr[i]; return v.ErrorCode == ERuntimeErrorCode.OK; }
                return false;
            }
            bool Has(string n) { int i; return n != null && ((fast != null && fast.Idx.TryGetValue(n, out i)) || (mid != null && mid.Idx.TryGetValue(n, out i)) || (slow != null && slow.Idx.TryGetValue(n, out i))); }
            double D(string n, double def) { SDataValueByName v; return Find(n, out v) ? ToDouble(v.DataValue) : def; }
            bool Bo(string n) { return D(n, 0) != 0; }

            internal static double ToDouble(SDataValue v)
            {
                switch (v.Type)
                {
                    case EPrimitiveDataType.Bool: return v.Bool ? 1 : 0;
                    case EPrimitiveDataType.Int8: return v.Int8;
                    case EPrimitiveDataType.Int16: return v.Int16;
                    case EPrimitiveDataType.Int32: return v.Int32;
                    case EPrimitiveDataType.Int64: return v.Int64;
                    case EPrimitiveDataType.UInt8: return v.UInt8;
                    case EPrimitiveDataType.UInt16: return v.UInt16;
                    case EPrimitiveDataType.UInt32: return v.UInt32;
                    case EPrimitiveDataType.UInt64: return v.UInt64;
                    case EPrimitiveDataType.Float: return v.Float;
                    case EPrimitiveDataType.Double: return v.Double;
                    default: return double.NaN;
                }
            }

            string JsonValue(string n)
            {
                SDataValueByName v;
                if (!Find(n, out v)) return "null";
                if (v.DataValue.Type == EPrimitiveDataType.Bool) return Json.B(v.DataValue.Bool);
                return Json.N(ToDouble(v.DataValue));
            }

            // ---------- Skrivning (knapper i browseren) ----------
            void DoWrites(double now)
            {
                for (int i = pulses.Count - 1; i >= 0; i--)
                {
                    if (now >= pulses[i].Key)
                    {
                        WriteReq r = pulses[i].Value;
                        pulses.RemoveAt(i);
                        foreach (string t in r.Tags) WriteOne(t, false);
                    }
                }
                while (true)
                {
                    WriteReq w;
                    lock (Lk) { if (writes.Count == 0) break; w = writes.Dequeue(); }
                    foreach (string t in w.Tags) WriteOne(t, w.Value);
                    if (w.PulseMs > 0) pulses.Add(new KeyValuePair<double, WriteReq>(now + w.PulseMs / 1000.0, w));
                }
            }

            void WriteOne(string tag, object value)
            {
                EPrimitiveDataType t;
                if (!types.TryGetValue(tag, out t)) { Console.WriteLine("PLCSIM: kan ikke skrive " + tag + " (findes ikke)"); return; }
                try
                {
                    double d = value is bool ? ((bool)value ? 1 : 0) : Convert.ToDouble(value, CultureInfo.InvariantCulture);
                    switch (t)
                    {
                        case EPrimitiveDataType.Bool: inst.WriteBool(tag, d != 0); break;
                        case EPrimitiveDataType.Int8: inst.WriteInt8(tag, (sbyte)Math.Round(d)); break;
                        case EPrimitiveDataType.Int16: inst.WriteInt16(tag, (short)Math.Round(d)); break;
                        case EPrimitiveDataType.Int32: inst.WriteInt32(tag, (int)Math.Round(d)); break;
                        case EPrimitiveDataType.UInt8: inst.WriteUInt8(tag, (byte)Math.Round(d)); break;
                        case EPrimitiveDataType.UInt16: inst.WriteUInt16(tag, (ushort)Math.Round(d)); break;
                        case EPrimitiveDataType.UInt32: inst.WriteUInt32(tag, (uint)Math.Round(d)); break;
                        case EPrimitiveDataType.Float: inst.WriteFloat(tag, (float)d); break;
                        case EPrimitiveDataType.Double: inst.WriteDouble(tag, d); break;
                        default: Console.WriteLine("PLCSIM: kan ikke skrive typen " + t + " (" + tag + ")"); break;
                    }
                }
                catch (Exception ex) { Console.WriteLine("PLCSIM: skrivefejl " + tag + ": " + ex.Message); }
            }

            // ---------- Positionsberegning ----------
            void RunSnap(Snap sn)
            {
                double dt = Math.Min(0.2, Math.Max(0, sn.T - lastT));
                lastT = Math.Max(lastT, sn.T);
                lastSnap = sn;
                Estimate(sn, sn.T, dt);
            }

            void Estimate(Snap sn, double now, double dt)
            {
                double[] tgt = { sn.P[0], sn.P[1], sn.P[2] };
                bool exec = sn.Exec, busy = sn.Busy, active = sn.Active;
                bool aborted = sn.Aborted, err = sn.Err;
                double rem = sn.Rem;
                double vmax = Math.Abs(sn.Vel);
                if (vmax <= 0 || double.IsNaN(vmax)) vmax = 100;
                bool tgtOk = !double.IsNaN(tgt[0]);
                if (exec || busy || queue.Count > 0) lastHotT = now;

                // 1) Nyt mål sendt? (målet er ændret, eller et nyt job starter med samme mål)
                bool changed = lastTarget == null || Dist(tgt, lastTarget) > 0.0005;
                if (tgtOk && (exec || busy) && (changed || (busy && !wasBusy && queue.Count == 0)))
                {
                    queue.Add((double[])tgt.Clone());
                    lastTarget = (double[])tgt.Clone();
                    newestActive = false;
                }
                wasBusy = busy;

                if (active && queue.Count > 0 && rem >= 0)
                {
                    // 2) Nyeste job kører: alle ældre er færdige. Positionen er præcis på linjen.
                    double[] target = queue[queue.Count - 1];
                    if (!newestActive)
                    {
                        newestStart = queue.Count >= 2 ? queue[queue.Count - 2] : (double[])cur.Clone();
                        if (queue.Count >= 2) { Copy(newestStart, cur); Push(true); }
                        queue.RemoveRange(0, queue.Count - 1);
                        newestActive = true;
                    }
                    double len = Dist(target, newestStart);
                    if (rem > len + 0.01 && len > 1e-6)
                    {
                        for (int i = 0; i < 3; i++) newestStart[i] = target[i] - (target[i] - newestStart[i]) / len * rem;
                        len = rem;
                    }
                    double f = len > 1e-6 ? Math.Max(0, Math.Min(1, rem / len)) : 0;
                    for (int i = 0; i < 3; i++) cur[i] = target[i] - (target[i] - newestStart[i]) * f;
                    segV = 0;
                }
                else if (!busy && queue.Count > 0)
                {
                    // 3) Ikke længere optaget: færdig (eller afbrudt)
                    if (!aborted && !err) { Copy(queue[queue.Count - 1], cur); }
                    queue.Clear();
                    newestActive = false;
                    segV = 0;
                    Push(true);
                }
                else if (busy && queue.Count >= 2)
                {
                    // 4) Ældre jobs i køen kører (nyeste venter): kør dem med modellen
                    MoveModel(dt, vmax);
                }

                // Jog og homing pr. akse (kun når der ikke kører lineære jobs)
                for (int a = 0; a < 3; a++)
                {
                    string j = c.Jog[a] + ".";
                    if (queue.Count == 0 && Bo(j + "Busy") && !Bo(j + "CommandAborted"))
                    {
                        lastHotT = now;
                        double v = Math.Abs(D(j + "Velocity", 0));
                        if (Bo(j + "JogForward")) cur[a] += v * dt;
                        else if (Bo(j + "JogBackward")) cur[a] -= v * dt;
                    }
                    string h = c.Home[a] + ".";
                    bool hd = Bo(h + "Done");
                    if (hd && !homeDoneOld[a]) { cur[a] = D(h + "Position", cur[a]); Push(true); }
                    homeDoneOld[a] = hd;
                }

                double instV = dt > 0 ? Dist(cur, prevPos) / dt : 0;
                Copy(cur, prevPos);
                vFilt += (instV - vFilt) * Math.Min(1, dt * 15);
                Push(false);
            }

            // Kør modellen mod queue[0] med trapez-profil; videre til næste (men aldrig ind i det nyeste job).
            void MoveModel(double dt, double vmax)
            {
                double acc = 1000;
                double left = dt;
                while (left > 1e-6 && queue.Count >= 2)
                {
                    double[] t = queue[0];
                    double d = Dist(t, cur);
                    if (d < 1e-4) { queue.RemoveAt(0); segV = 0; Push(true); continue; }
                    double vStop = Math.Sqrt(2 * acc * d);
                    segV = Math.Min(Math.Min(segV + acc * left, vmax), vStop);
                    double step = Math.Max(segV * left, 1e-4);
                    if (step >= d)
                    {
                        Copy(t, cur);
                        left -= segV > 0 ? d / segV : left;
                        queue.RemoveAt(0);
                        segV = 0;
                        Push(true);
                    }
                    else
                    {
                        for (int i = 0; i < 3; i++) cur[i] += (t[i] - cur[i]) / d * step;
                        left = 0;
                    }
                }
            }

            void Publish()
            {
                lock (Lk)
                {
                    Copy(cur, pos);
                    for (int i = 0; i < 3; i++) maal[i] = D(c.MaalXYZ + "[" + (i + 1) + "]", double.NaN);
                    speed = vFilt < 0.5 ? 0 : vFilt;
                    go = Bo(c.Go);
                    onPos = Bo(c.OnPos);
                    kinFejl = Bo(c.KinFejl);
                    bevAktiv = queue.Count > 0;
                    for (int a = 0; a < 3; a++)
                    {
                        aEn[a] = Bo(c.AkseStatus[a] + "[0]");
                        aFejl[a] = Bo(c.AkseStatus[a] + "[1]");
                        aHomed[a] = Bo(c.AkseStatus[a] + "[5]");
                    }
                    Dictionary<string, string> kv = new Dictionary<string, string>();
                    foreach (string k in c.KnapTags) kv[k] = JsonValue(k);
                    foreach (string k in visTags) kv[k] = JsonValue(k);
                    knapVaerdier = kv;
                    tjekJson = Tjek();
                }
            }

            // Fejlfinding: hvad kan være galt? (niveau: ok, info, advarsel, fejl)
            string Tjek()
            {
                double now = clock.Elapsed.TotalSeconds;
                List<string> l = new List<string>();
                Action<string, string, string> add = (niv, tekst, hjaelp) =>
                    l.Add("{\"niveau\":" + Json.Q(niv) + ",\"tekst\":" + Json.Q(tekst) + ",\"hjaelp\":" + Json.Q(hjaelp ?? "") + "}");
                string[] ax = { "X", "Y", "Z" };

                if (cpu != "Run")
                    add("fejl", "CPU'en står i " + (cpu == "" ? "?" : cpu.ToUpper()), "Tryk RUN i PLCSIM Advanced-panelet (ikonet ved uret).");
                if (!Has(c.Bev + ".RemainingDistance"))
                    add("fejl", "Grundprogrammets bevægelsesblok blev ikke fundet", "Simulatoren følger MC_MoveLinearAbsolute fra grundprogrammet. Er det loadede program bygget på grundprogrammet?");

                bool nogenEnable = false, alleTaendt = true, simMangler = false;
                for (int a = 0; a < 3; a++)
                {
                    string pw = c.Power[a] + ".";
                    bool en = Bo(pw + "Enable"), st = Bo(pw + "Status");
                    if (!Has(pw + "Status")) { en = false; st = aEn[a]; }
                    nogenEnable |= en;
                    if (en && !st) { if (enableSince[a] < 0) enableSince[a] = now; }
                    else enableSince[a] = -1;
                    if (!aEn[a]) alleTaendt = false;
                    if (enableSince[a] >= 0 && now - enableSince[a] > 2.0)
                    {
                        simMangler = true;
                        double eid = D(pw + "ErrorId", 0);
                        add("fejl", ax[a] + "-aksen vil ikke tænde" + (eid != 0 ? " (fejlkode 16#" + ((int)eid).ToString("X4") + ")" : ""),
                            "Har du slået \"Activate simulation\" til på aksen? TIA: Technology objects → aksen → Configuration → Parameter view → Basic parameters → Activate simulation = true. Download derefter igen.");
                    }
                    else if (aFejl[a])
                        add("fejl", ax[a] + "-aksen står i fejl",
                            "Tryk \"Reset fejl\". Skete det ude ved kanten af pladen, har pennen nok ramt aksens software-endestop (Position limits i aksens konfiguration).");
                }
                if (!simMangler && !nogenEnable && !alleTaendt)
                    add("info", "Akserne er slukket", "Tryk \"Enable alle\".");
                if (kinFejl && !aFejl[0] && !aFejl[1] && !aFejl[2])
                    add("fejl", "Kinematikken står i fejl", "Tryk \"Reset fejl\".");
                if (visTags.Count == 0)
                    add("info", "Ingen knapper fra dit eget program endnu", "Tryk \"+ Tilføj\" under \"Mit program\" og vælg fx din startknap.");
                lock (Lk) { if (mangler.Count > 0) add("advarsel", "Nogle variabler findes ikke i programmet", string.Join(", ", mangler.ToArray())); }
                return "[" + string.Join(",", l.ToArray()) + "]";
            }

            void Push(bool force)
            {
                double d = double.IsNaN(lastSamplePos[0]) ? 1e9 : Dist(cur, lastSamplePos);
                // Ligeud er mellempunkter unødvendige for tegningen: 0,5 mm er nok til pennens bevægelse.
                // Hjørner og mål gemmes altid (force).
                if (d < (force ? 0.0001 : 0.5)) return;
                Copy(cur, lastSamplePos);
                lock (Lk)
                {
                    seq++;
                    Sample s = new Sample();
                    s.Seq = seq; s.X = cur[0]; s.Y = cur[1]; s.Z = cur[2];
                    samples.Add(s);
                    // Plads til lang tid: en skjult browserfane henter kun punkter sjældent.
                    if (samples.Count > 200000) samples.RemoveRange(0, samples.Count - 150000);
                }
            }

            static double Dist(double[] a, double[] b)
            {
                double dx = a[0] - b[0], dy = a[1] - b[1], dz = a[2] - b[2];
                return Math.Sqrt(dx * dx + dy * dy + dz * dz);
            }
            static void Copy(double[] from, double[] to) { to[0] = from[0]; to[1] = from[1]; to[2] = from[2]; }
        }
#endif
    }
}
