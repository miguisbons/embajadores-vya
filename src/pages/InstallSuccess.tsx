import { CheckCircle2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import vackstagesLogo from "@/assets/vackstages-logo.png";

const InstallSuccess = () => {
  return (
    <div className="wave-gradient relative flex min-h-screen items-center justify-center p-4">
      <div className="wave-overlay absolute inset-0" />
      
      <Card className="relative z-10 w-full max-w-md border-0 bg-card/95 text-center shadow-2xl backdrop-blur-sm">
        <CardContent className="space-y-6 pb-8 pt-8">
          <img
            src={vackstagesLogo}
            alt="Core by VA"
            className="mx-auto h-24 object-contain"
          />
          
          <div className="flex justify-center">
            <div className="flex h-20 w-20 items-center justify-center rounded-full bg-primary/10">
              <CheckCircle2 className="h-12 w-12 text-primary" />
            </div>
          </div>
          
          <div className="space-y-2">
            <h1 className="text-2xl font-bold text-foreground">
              ¡Felicidades!
            </h1>
            <p className="text-lg text-muted-foreground">
              Tu cuenta ya está conectada exitosamente.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default InstallSuccess;
