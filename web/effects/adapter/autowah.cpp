#include "Effects/autowah.cpp"

[[clang::no_destroy]] static daisysp::Autowah fx;
static float samples[128];
extern "C" float *init(float rate,float a,float b,float c,float d) {
    fx.Init(rate); fx.SetWah(a); fx.SetDryWet(b); fx.SetLevel(c);
    return samples;
}
extern "C" void process(unsigned count) {
    for(unsigned i=0;i<count && i<128;++i) {
        float x=samples[i];
        samples[i]=fx.Process(x);
    }
}
