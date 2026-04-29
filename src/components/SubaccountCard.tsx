import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Mail, Phone, MapPin, Clock, Trash2, Settings, MoreVertical, Image, Pause, Play } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import type { Tables } from '@/integrations/supabase/types';

type Subaccount = Tables<'ghl_subaccounts'>;

interface SubaccountCardProps {
  subaccount: Subaccount;
  onDelete?: (locationId: string) => void;
  onUpdateBranding?: (subaccount: Subaccount) => void;
  onUpdateStatus?: (subaccount: Subaccount) => void;
}

const SubaccountCard = ({ subaccount, onDelete, onUpdateBranding, onUpdateStatus }: SubaccountCardProps) => {
  const isActive = subaccount.status === 'active';

  const getStatusColor = (status: string | null) => {
    switch (status) {
      case 'active':
        return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600';
      case 'inactive':
        return 'border-amber-500/30 bg-amber-500/10 text-amber-600';
      case 'suspended':
        return 'border-rose-500/30 bg-rose-500/10 text-rose-600';
      default:
        return 'border-muted bg-muted text-muted-foreground';
    }
  };

  const formatLocation = () => {
    const parts = [subaccount.city, subaccount.state, subaccount.country].filter(Boolean);
    return parts.join(', ') || 'No location';
  };

  return (
    <Card className="group overflow-hidden border-2 border-transparent bg-card transition-all duration-300 hover:border-primary/20 hover:shadow-lg hover:shadow-primary/5">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-2">
            <CardTitle className="truncate text-lg font-semibold text-foreground">
              {subaccount.business_name}
            </CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className={`text-xs font-medium ${getStatusColor(subaccount.status)}`}>
                {subaccount.status || 'Unknown'}
              </Badge>
              {subaccount.custom_logo_url && (
                <Badge variant="secondary" className="gap-1 bg-secondary text-secondary-foreground">
                  <Image className="h-3 w-3" />
                  Logo
                </Badge>
              )}
            </div>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button 
                variant="ghost" 
                size="icon" 
                className="h-8 w-8 shrink-0 opacity-100 sm:opacity-0 sm:transition-opacity sm:group-hover:opacity-100"
              >
                <MoreVertical className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem 
                onClick={() => onUpdateStatus?.(subaccount)}
                className="cursor-pointer gap-2"
              >
                {isActive ? (
                  <>
                    <Pause className="h-4 w-4 text-amber-500" />
                    Pausar
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4 text-emerald-500" />
                    Activar
                  </>
                )}
              </DropdownMenuItem>
              <DropdownMenuItem 
                onClick={() => onUpdateBranding?.(subaccount)}
                className="cursor-pointer gap-2"
              >
                <Settings className="h-4 w-4" />
                Personalizar Logo
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem 
                onClick={() => onDelete?.(subaccount.ghl_location_id)}
                className="cursor-pointer gap-2 text-destructive focus:text-destructive"
              >
                <Trash2 className="h-4 w-4" />
                Eliminar
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted">
            <Mail className="h-4 w-4" />
          </div>
          <span className="truncate">{subaccount.email}</span>
        </div>
        
        {subaccount.phone && (
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted">
              <Phone className="h-4 w-4" />
            </div>
            <span>{subaccount.phone}</span>
          </div>
        )}
        
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted">
            <MapPin className="h-4 w-4" />
          </div>
          <span className="truncate">{formatLocation()}</span>
        </div>
        
        {subaccount.timezone && (
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted">
              <Clock className="h-4 w-4" />
            </div>
            <span>{subaccount.timezone}</span>
          </div>
        )}
        
        <div className="border-t border-border pt-3">
          <span className="text-xs text-muted-foreground">
            Creado: {new Date(subaccount.created_at).toLocaleDateString('es-ES', {
              year: 'numeric',
              month: 'short',
              day: 'numeric'
            })}
          </span>
        </div>
      </CardContent>
    </Card>
  );
};

export default SubaccountCard;
